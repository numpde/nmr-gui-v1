import type { JobRef } from "../../../api/job-ref";
import type { ApiClient } from "../../../api/client";
import {
  buildJobDescriptionUpdateUrl,
  buildUnsignedJobDescriptionUpdateBody,
  type JobDescriptionUpdateResult,
  type SignedJobDescriptionUpdateRequest
} from "../../../api/job-description-update";
import {
  requireJobDescription,
  type JobDescription
} from "../../../api/job-description";
import type { JobSnapshot } from "../../../api/job-snapshot";
import type { Rfc9421SignedRequest } from "../../../auth/rfc9421-signing";
import { problemSummary } from "../../../api/problem-response";
import { RequestInputError } from "../../../api/request-input-error";
import type { ImportedSigningCredential } from "../../../auth/client-signing-credential";
import { redactText } from "../../../diagnostics/redaction";
import {
  developerRequestSnapshot,
  developerSnapshotFromJobDescriptionUpdateResult,
  freezeDeveloperSnapshot
} from "../developer-request-evidence";
import { jsonRequestRenderSecrets } from "../developer-request-secrets";
import {
  type JobDescriptionUpdateController,
  type JobDescriptionUpdateResolvedCandidate,
  type JobDescriptionUpdateStartCandidate,
  type JobDescriptionUpdateUnconfirmed
} from "../job-description-update-controller";
import type {
  JobDescriptionUpdateNotTracked,
  JobDescriptionUpdatePreparing,
  JobDescriptionUpdateTarget
} from "../job-description-update-state";
import {
  jobDescriptionUpdateStartAdmission
} from "../job-description-update-start-admission";
import type { JobListState } from "../job-list-state";
import {
  sameJobRequestScope,
  type JobRequestScope
} from "../job-request-scope";
import type { SelectedJob, SelectedJobState } from "../selected-job-state";
import type { SignedJsonInput } from "../signed-request-preparation";
import type { SignedRequestRun } from "../signed-request-runtime";

type JobDescriptionUpdateRunner = (
  request: SignedJobDescriptionUpdateRequest
) => Promise<JobDescriptionUpdateResult>;
type JobDescriptionUpdateRequestRun = SignedRequestRun<"job-description-update">;
type JobDescriptionUpdateSigningInput = Omit<
  SignedJsonInput<"PATCH">,
  "method"
>;
type JobDescriptionUpdateSigning = (
  input: JobDescriptionUpdateSigningInput
) => Promise<Rfc9421SignedRequest<"PATCH", string>>;
type JobDescriptionUpdateSignedRequests = Readonly<{
  cancelCurrent: () => void;
  begin: () => JobDescriptionUpdateRequestRun;
  isCurrent: (request: JobDescriptionUpdateRequestRun) => boolean;
  release: (request: JobDescriptionUpdateRequestRun) => void;
  publishHandoff: (
    snapshot: import("../developer-request-evidence").DeveloperSnapshot<"job-description-update">,
    request: JobDescriptionUpdateRequestRun
  ) => boolean;
  publishSettlement: (
    snapshot: import("../developer-request-evidence").DeveloperSnapshot<"job-description-update">,
    request: JobDescriptionUpdateRequestRun
  ) => boolean;
}>;

type AdmittedJobDescriptionUpdate = Readonly<{
  selectedJob: SelectedJob;
  update: JobDescriptionUpdateResolvedCandidate;
  rawDescription: string;
  credential: ImportedSigningCredential;
  credentialRevision: number;
  apiClient: ApiClient;
  scope: JobRequestScope;
}>;

export type JobDescriptionUpdateCoordinator = Readonly<{
  save: (
    selectedJob: SelectedJob,
    update: JobDescriptionUpdateStartCandidate,
    rawDescription: string
  ) => void;
  pauseRecovery: (candidate: JobDescriptionUpdateUnconfirmed) => void;
  cancelPreparation: (candidate: JobDescriptionUpdatePreparing) => void;
  resumeRecovery: (candidate: JobDescriptionUpdateNotTracked) => void;
  discardRecovery: (candidate: JobDescriptionUpdateNotTracked) => void;
}>;

export type JobDescriptionUpdateCoordinatorPorts = Readonly<{
  controller: Pick<
    JobDescriptionUpdateController,
    | "read"
    | "recordInvalidInput"
    | "clearResolved"
    | "beginPreparation"
    | "recordPreparationFailure"
    | "recordHandoff"
    | "recordResult"
    | "stopTracking"
    | "cancelPreparation"
    | "resumeTracking"
    | "discardRecovery"
  >;
  signedRequests: JobDescriptionUpdateSignedRequests;
  signedRequestPreparer: Readonly<{ sign: JobDescriptionUpdateSigning }>;
  runJobDescriptionUpdate: JobDescriptionUpdateRunner;
  armTabLocalRecovery: () => void;
  readSelectedJob: () => SelectedJobState;
  readJobList: () => JobListState;
  readCurrentTarget: () => JobDescriptionUpdateTarget | null;
  readCurrentJobScope: () => JobRequestScope | undefined;
  readCredentialAuthority: () => Readonly<{
    credential: ImportedSigningCredential | null;
    credentialRevision: number;
    credentialImportRunning: boolean;
  }>;
  readApiClient: () => ApiClient;
  credentialIsUsable: (
    credential: ImportedSigningCredential | null,
    apiOrigin: string
  ) => boolean;
  acceptSuccessfulUpdate: (
    scope: JobRequestScope,
    snapshot: JobSnapshot
  ) => void;
  reportIssue: (jobRef: JobRef, message: string) => void;
}>;

const PORT_FAILURE_MESSAGE =
  "The API may have received the description update, but no outcome was received. The description may already have changed.";

export function createJobDescriptionUpdateCoordinator(
  ports: JobDescriptionUpdateCoordinatorPorts
): JobDescriptionUpdateCoordinator {
  const {
    controller,
    signedRequests,
    signedRequestPreparer,
    runJobDescriptionUpdate,
    armTabLocalRecovery,
    readSelectedJob,
    readJobList,
    readCurrentTarget,
    readCurrentJobScope,
    readCredentialAuthority,
    readApiClient,
    credentialIsUsable,
    acceptSuccessfulUpdate,
    reportIssue
  } = ports;

  function save(
    selectedJob: SelectedJob,
    update: JobDescriptionUpdateStartCandidate,
    rawDescription: string
  ): void {
    if (readSelectedJob() !== selectedJob || controller.read() !== update) {
      return;
    }
    const authority = readCredentialAuthority();
    const apiClient = readApiClient();
    const admission = jobDescriptionUpdateStartAdmission({
      credential: authority.credential,
      credentialImportRunning: authority.credentialImportRunning,
      apiOrigin: apiClient.origin,
      scope: readCurrentJobScope(),
      selectedJob,
      jobList: readJobList(),
      update,
      credentialIsUsable
    });
    if (admission.status === "blocked") return;
    void executeAdmittedDescriptionUpdate({
      selectedJob: admission.selectedJob,
      update: admission.previousUpdate,
      rawDescription,
      credential: admission.credential,
      credentialRevision: authority.credentialRevision,
      apiClient,
      scope: admission.scope
    });
  }

  function pauseRecovery(candidate: JobDescriptionUpdateUnconfirmed): void {
    controller.stopTracking(candidate);
  }

  function cancelPreparation(candidate: JobDescriptionUpdatePreparing): void {
    if (controller.read() !== candidate) return;
    signedRequests.cancelCurrent();
    controller.cancelPreparation(candidate);
  }

  function resumeRecovery(candidate: JobDescriptionUpdateNotTracked): void {
    controller.resumeTracking(candidate, readCurrentTarget());
  }

  function discardRecovery(candidate: JobDescriptionUpdateNotTracked): void {
    controller.discardRecovery(candidate);
  }

  async function executeAdmittedDescriptionUpdate(
    admission: AdmittedJobDescriptionUpdate
  ): Promise<void> {
    let description: JobDescription;
    try {
      description = requireJobDescription(
        "Job description",
        admission.rawDescription
      );
    } catch (error) {
      recordInvalidDescription(admission, error);
      return;
    }

    if (
      description === admission.selectedJob.snapshot.description
    ) {
      if (
        admission.update.status === "saved" ||
        admission.update.status === "observed" ||
        admission.update.status === "invalid"
      ) controller.clearResolved(admission.update);
      return;
    }

    const preparing = controller.beginPreparation(admission.update, {
      apiOrigin: admission.scope.apiOrigin,
      actorRef: admission.scope.principalRef,
      projectRef: admission.scope.projectRef,
      jobRef: admission.scope.jobRef,
      description
    });
    if (preparing === undefined) return;

    const request = signedRequests.begin();
    try {
      const url = buildJobDescriptionUpdateUrl(admission.apiClient, {
        jobRef: admission.scope.jobRef
      });
      const body = buildUnsignedJobDescriptionUpdateBody({ description });
      const renderSecrets = jsonRequestRenderSecrets(
        admission.credential.credentialId,
        [admission.scope.jobRef, description],
        body
      );
      let signedRequest;
      try {
        signedRequest = await signedRequestPreparer.sign({
          credential: admission.credential,
          url,
          body,
          expectedApiOrigin: admission.scope.apiOrigin
        });
      } catch (error) {
        if (!signedRequests.isCurrent(request)) return;
        const failure = controller.recordPreparationFailure(
          preparing,
          safePreparationFailure(error)
        );
        if (failure === undefined) {
          throw new Error(
            "Description preparation failure lost its active candidate."
          );
        }
        if (failure.status === "invalid") {
          reportIssue(failure.jobRef, failure.message);
        }
        return;
      }
      if (!signedRequests.isCurrent(request)) return;
      if (!currentAuthorityMatches(admission, preparing)) {
        const failure = controller.recordPreparationFailure(
          preparing,
          "The selected Job or signing credential changed, or a credential import started, before the description update was sent. No request was sent."
        );
        if (failure === undefined) {
          throw new Error("Description preparation lost its active candidate.");
        }
        if (failure.status === "invalid") {
          reportIssue(failure.jobRef, failure.message);
        }
        return;
      }

      const requestSnapshot = developerRequestSnapshot({
        owner: request.lease.owner,
        method: signedRequest.method,
        url: signedRequest.url,
        headers: signedRequest.headers,
        secrets: renderSecrets
      });
      const running = controller.recordHandoff(preparing);
      if (running === undefined) {
        throw new Error("Description handoff lost its active preparation.");
      }
      if (!signedRequests.publishHandoff(requestSnapshot, request)) {
        return;
      }
      armTabLocalRecovery();

      let result: JobDescriptionUpdateResult;
      try {
        result = await runJobDescriptionUpdate({
          signedRequest,
          expectedApiOrigin: admission.scope.apiOrigin,
          expectedJob: admission.selectedJob.snapshot,
          signal: request.lease.signal
        });
      } catch {
        if (!signedRequests.isCurrent(request)) return;
        const settled = controller.recordResult(
          running,
          { kind: "unconfirmed", message: PORT_FAILURE_MESSAGE }
        );
        if (settled === undefined) {
          throw new Error("Description port failure lost its active request.");
        }
        if (settled.status === "unconfirmed") reportIssue(settled.jobRef, settled.message);
        signedRequests.publishSettlement(
          freezeDeveloperSnapshot({
            ...requestSnapshot,
            outcome: {
              kind: "client",
              cause: "port-failure",
              message: redactText(
                PORT_FAILURE_MESSAGE,
                renderSecrets
              )
            }
          }),
          request
        );
        return;
      }
      if (!signedRequests.isCurrent(request)) return;

      const settled = controller.recordResult(
        running,
        settlementEvidence(result, renderSecrets)
      );
      if (settled === undefined) {
        throw new Error("Description settlement lost its active request.");
      }
      const settledSnapshot = freezeDeveloperSnapshot({
        ...requestSnapshot,
        ...developerSnapshotFromJobDescriptionUpdateResult(
          result,
          renderSecrets
        )
      });
      if (!signedRequests.publishSettlement(settledSnapshot, request)) {
        return;
      }
      if (settled.status === "invalid" || settled.status === "unconfirmed") {
        reportIssue(settled.jobRef, settled.message);
      }
      if (result.status !== "success") return;
      acceptSuccessfulUpdate(admission.scope, result.response.job);
    } finally {
      signedRequests.release(request);
    }
  }

  function recordInvalidDescription(
    admission: AdmittedJobDescriptionUpdate,
    error: unknown
  ): void {
    const message = error instanceof Error
      ? error.message
      : "Job description is invalid.";
    const invalid = controller.recordInvalidInput(admission.update, {
      jobRef: admission.scope.jobRef,
      attemptedDescription: admission.rawDescription,
      message
    });
    if (invalid !== undefined) reportIssue(invalid.jobRef, invalid.message);
  }

  function currentAuthorityMatches(
    admission: AdmittedJobDescriptionUpdate,
    preparing: Parameters<JobDescriptionUpdateController["recordHandoff"]>[0]
  ): boolean {
    if (controller.read() !== preparing) return false;
    const credentialAuthority = readCredentialAuthority();
    const apiClient = readApiClient();
    const currentScope = readCurrentJobScope();
    return !credentialAuthority.credentialImportRunning &&
      credentialAuthority.credential === admission.credential &&
      credentialAuthority.credentialRevision === admission.credentialRevision &&
      credentialAuthority.credential?.principalRef === admission.scope.principalRef &&
      apiClient.origin === admission.scope.apiOrigin &&
      currentScope !== undefined &&
      sameJobRequestScope(currentScope, admission.scope) &&
      credentialIsUsable(
        credentialAuthority.credential,
        admission.scope.apiOrigin
      );
  }

  return Object.freeze({
    save,
    pauseRecovery,
    cancelPreparation,
    resumeRecovery,
    discardRecovery
  });
}

function settlementEvidence(
  result: JobDescriptionUpdateResult,
  renderSecrets: readonly string[]
): Parameters<JobDescriptionUpdateController["recordResult"]>[1] {
  if (result.status === "success") {
    return { kind: "success", description: result.response.job.description };
  }
  if (result.status === "rejected") {
    return {
      kind: "rejected",
      httpStatus: result.httpStatus,
      summary: redactText(problemSummary(result.problem), renderSecrets)
    };
  }
  return { kind: "unconfirmed", message: result.message };
}

function safePreparationFailure(error: unknown): string {
  return error instanceof RequestInputError
    ? error.message
    : "Description update could not be prepared. No request was sent.";
}
