import type { ApiClient } from "../../../api/client";
import {
  buildJobDeletionUrl,
  type JobDeletionResult,
  type SignedJobDeletionRequest
} from "../../../api/job-deletion";
import { problemSummary } from "../../../api/problem-response";
import { UNCONFIRMED_DELETION_STOP_RETRY_MESSAGE } from "../../../api/deletion-presentation";
import type { ImportedSigningCredential } from "../../../auth/client-signing-credential";
import type { Rfc9421SignedRequest } from "../../../auth/rfc9421-signing";
import { redactText } from "../../../diagnostics/redaction";
import { safeSignedActionError } from "../signed-action-error";
import {
  developerRequestSnapshot,
  developerSnapshotFromJobDeletionResult,
  type JobDeletionDeveloperSnapshot
} from "../developer-request-evidence";
import { bodylessRequestRenderSecrets } from "../developer-request-secrets";
import type {
  JobDeletionController,
  JobDeletionSettlement,
  JobDeletionPreparing,
  JobDeletionRunning,
  JobDeletionUnconfirmed
} from "../job-deletion-controller";
import { jobDeletionProjectScope } from "../job-deletion-state";
import {
  sameJobRequestScope,
  type JobRequestScope
} from "../job-request-scope";
import type { SelectedJob, SelectedJobState } from "../selected-job-state";
import type { SignedBodylessInput } from "../signed-request-preparation";
import type { SignedRequestRun } from "../signed-request-runtime";

type JobDeletionRequestRun = SignedRequestRun<"job-deletion">;

type JobDeletionRequests = Readonly<{
  begin: () => JobDeletionRequestRun;
  cancelCurrent: () => void;
  isCurrent: (request: JobDeletionRequestRun) => boolean;
  release: (request: JobDeletionRequestRun) => void;
  publishHandoff: (
    snapshot: JobDeletionDeveloperSnapshot,
    request: JobDeletionRequestRun
  ) => boolean;
  publishSettlement: (
    snapshot: JobDeletionDeveloperSnapshot,
    request: JobDeletionRequestRun
  ) => boolean;
}>;

export type JobDeletionCoordinator = Readonly<{
  deleteExact: (candidate: SelectedJob) => void;
  retryExact: (candidate: JobDeletionUnconfirmed) => void;
  cancelPreparation: (candidate: JobDeletionPreparing) => boolean;
  stopWaiting: (candidate: JobDeletionRunning) => boolean;
  discardRecovery: (candidate: JobDeletionUnconfirmed) => boolean;
}>;

export type JobDeletionCoordinatorPorts = Readonly<{
  controller: Pick<
    JobDeletionController,
    | "read"
    | "admit"
    | "markRunning"
    | "recordPreparationFailure"
    | "recordResult"
    | "recordPortFailure"
    | "stopWaiting"
    | "cancelPreparation"
    | "retryPreparation"
    | "discardRecovery"
  >;
  signedRequests: JobDeletionRequests;
  signedRequestPreparer: Readonly<{
    sign: (
      input: SignedBodylessInput
    ) => Promise<Rfc9421SignedRequest<"DELETE", undefined>>;
  }>;
  runJobDeletion: (
    request: SignedJobDeletionRequest
  ) => Promise<JobDeletionResult>;
  readSelectedJob: () => SelectedJobState;
  readCurrentJobScope: () => JobRequestScope | undefined;
  readCredentialAuthority: () => Readonly<{
    credential: ImportedSigningCredential | null;
    credentialRevision: number;
  }>;
  readApiClient: () => ApiClient;
  credentialIsUsable: (
    credential: ImportedSigningCredential | null,
    apiOrigin: string
  ) => boolean;
  armTabLocalRecovery: () => void;
  reportDefinitiveFailure: (message: string) => void;
  applyCommittedDeletion: (
    committed: Extract<
      import("../job-deletion-state").JobDeletionState,
      { status: "committed" }
    >
  ) => void;
}>;

const PORT_FAILURE_MESSAGE =
  "The API may have received the deletion, but no outcome was received. The Job may already have been deleted.";

export function createJobDeletionCoordinator(
  ports: JobDeletionCoordinatorPorts
): JobDeletionCoordinator {
  function deleteExact(candidate: SelectedJob): void {
    if (ports.readSelectedJob() !== candidate || candidate.observation !== "current") {
      return;
    }
    const scope = ports.readCurrentJobScope();
    const authority = ports.readCredentialAuthority();
    const apiClient = ports.readApiClient();
    if (
      scope === undefined ||
      !sameJobRequestScope(scope, {
        ...candidate.target.scope,
        jobRef: candidate.target.selection
      }) ||
      authority.credential === null ||
      authority.credentialRevision !== scope.credentialRevision ||
      apiClient.origin !== scope.apiOrigin ||
      !ports.credentialIsUsable(authority.credential, scope.apiOrigin)
    ) return;
    const preparing = ports.controller.admit(
      candidate.target.scope,
      candidate.target.selection
    );
    if (preparing !== undefined) {
      void execute(preparing, authority.credential, apiClient);
    }
  }

  function retryExact(candidate: JobDeletionUnconfirmed): void {
    const selectedJob = ports.readSelectedJob();
    if (
      selectedJob === undefined ||
      selectedJob.observation !== "current" ||
      selectedJob.target.selection !== candidate.jobRef ||
      !sameJobRequestScope(
        {
          ...selectedJob.target.scope,
          jobRef: selectedJob.target.selection
        },
        {
          ...jobDeletionProjectScope(candidate),
          jobRef: candidate.jobRef
        }
      )
    ) return;
    const scope = ports.readCurrentJobScope();
    const authority = ports.readCredentialAuthority();
    const apiClient = ports.readApiClient();
    const candidateScope = {
      ...jobDeletionProjectScope(candidate),
      credentialRevision: authority.credentialRevision
    };
    if (
      scope === undefined ||
      authority.credential === null ||
      authority.credential.principalRef !== candidate.actorRef ||
      apiClient.origin !== candidate.apiOrigin ||
      !sameJobRequestScope(scope, {
        ...candidateScope,
        jobRef: candidate.jobRef
      }) ||
      !ports.credentialIsUsable(authority.credential, candidate.apiOrigin)
    ) return;
    const preparing = ports.controller.retryPreparation(
      candidate,
      candidateScope
    );
    if (preparing !== undefined) {
      void execute(preparing, authority.credential, apiClient);
    }
  }

  function cancelPreparation(candidate: JobDeletionPreparing): boolean {
    if (ports.controller.read() !== candidate) return false;
    ports.signedRequests.cancelCurrent();
    return ports.controller.cancelPreparation(candidate) !== undefined;
  }

  function stopWaiting(candidate: JobDeletionRunning): boolean {
    if (ports.controller.read() !== candidate) return false;
    ports.signedRequests.cancelCurrent();
    return ports.controller.stopWaiting(candidate) !== undefined;
  }

  function discardRecovery(candidate: JobDeletionUnconfirmed): boolean {
    return ports.controller.discardRecovery(candidate) !== undefined;
  }

  async function execute(
    preparing: JobDeletionPreparing,
    credential: ImportedSigningCredential,
    apiClient: ApiClient
  ): Promise<void> {
    const request = ports.signedRequests.begin();
    const renderSecrets = bodylessRequestRenderSecrets(
      credential.credentialId,
      [preparing.jobRef]
    );
    try {
      let signedRequest: Rfc9421SignedRequest<"DELETE", undefined>;
      try {
        signedRequest = await ports.signedRequestPreparer.sign({
          credential,
          url: buildJobDeletionUrl(apiClient, preparing.jobRef),
          expectedApiOrigin: preparing.apiOrigin
        });
      } catch (error) {
        if (ownsPreparation(preparing, credential, request)) {
          const failed = ports.controller.recordPreparationFailure(
            preparing,
            safeSignedActionError(error, "Job deletion could not be signed.")
          );
          if (failed?.status === "invalid" || failed?.status === "rejected") {
            ports.reportDefinitiveFailure(failed.message);
          }
        } else {
          ports.controller.cancelPreparation(preparing);
        }
        return;
      }
      if (!ownsPreparation(preparing, credential, request)) {
        ports.controller.cancelPreparation(preparing);
        return;
      }

      const requestSnapshot = developerRequestSnapshot({
        owner: "job-deletion",
        method: signedRequest.method,
        url: signedRequest.url,
        headers: signedRequest.headers,
        secrets: renderSecrets
      });
      const running = ports.controller.markRunning(preparing);
      if (
        running === undefined ||
        !ports.signedRequests.publishHandoff(requestSnapshot, request)
      ) return;
      ports.armTabLocalRecovery();

      let result: JobDeletionResult;
      try {
        result = await ports.runJobDeletion({
          signedRequest,
          expectedApiOrigin: preparing.apiOrigin,
          signal: request.lease.signal
        });
      } catch {
        settlePortFailure(running, requestSnapshot, request);
        return;
      }
      if (!ports.signedRequests.isCurrent(request)) return;
      const settled = ports.controller.recordResult(
        running,
        deletionSettlement(result, renderSecrets, running.resume)
      );
      if (settled === undefined) return;
      if (!ports.signedRequests.publishSettlement(
        {
          ...requestSnapshot,
          ...developerSnapshotFromJobDeletionResult(result, renderSecrets)
        },
        request
      )) return;
      if (settled.status === "committed") {
        ports.applyCommittedDeletion(settled);
      } else if (settled.status === "invalid" || settled.status === "rejected") {
        ports.reportDefinitiveFailure(settled.message);
      }
    } finally {
      ports.signedRequests.release(request);
    }
  }

  function ownsPreparation(
    preparing: JobDeletionPreparing,
    credential: ImportedSigningCredential,
    request: JobDeletionRequestRun
  ): boolean {
    const authority = ports.readCredentialAuthority();
    const scope = ports.readCurrentJobScope();
    const selectedJob = ports.readSelectedJob();
    const deletionScope = {
      ...jobDeletionProjectScope(preparing),
      jobRef: preparing.jobRef
    };
    return ports.signedRequests.isCurrent(request) &&
      ports.controller.read() === preparing &&
      authority.credential === credential &&
      authority.credentialRevision === preparing.credentialRevision &&
      scope !== undefined &&
      sameJobRequestScope(scope, deletionScope) &&
      selectedJob !== undefined &&
      selectedJob.observation === "current" &&
      sameJobRequestScope(
        {
          ...selectedJob.target.scope,
          jobRef: selectedJob.target.selection
        },
        deletionScope
      ) &&
      ports.readApiClient().origin === preparing.apiOrigin &&
      ports.credentialIsUsable(credential, preparing.apiOrigin);
  }

  function settlePortFailure(
    running: JobDeletionRunning,
    requestSnapshot: JobDeletionDeveloperSnapshot,
    request: JobDeletionRequestRun
  ): void {
    if (!ports.signedRequests.isCurrent(request)) return;
    if (ports.controller.recordPortFailure(running, PORT_FAILURE_MESSAGE) === undefined) {
      return;
    }
    ports.signedRequests.publishSettlement({
      ...requestSnapshot,
      outcome: {
        kind: "client",
        cause: "port-failure",
        message: PORT_FAILURE_MESSAGE
      }
    }, request);
  }

  return Object.freeze({
    deleteExact,
    retryExact,
    cancelPreparation,
    stopWaiting,
    discardRecovery
  });
}

function deletionSettlement(
  result: JobDeletionResult,
  renderSecrets: readonly string[],
  resume: JobDeletionRunning["resume"]
): JobDeletionSettlement {
  if (result.status === "committed") return { status: "committed" };
  if (result.status === "rejected") {
    const summary = redactText(problemSummary(result.problem), renderSecrets);
    return {
      status: "rejected",
      httpStatus: result.httpStatus,
      summary: resume === "unconfirmed" && result.httpStatus === 403 &&
        result.problem.code === "authorization_denied"
        ? `${summary} ${UNCONFIRMED_DELETION_STOP_RETRY_MESSAGE}`
        : summary
    };
  }
  return {
    status: "unconfirmed",
    message: redactText(result.message, renderSecrets)
  };
}
