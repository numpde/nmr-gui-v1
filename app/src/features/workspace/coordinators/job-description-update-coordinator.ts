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
  jobDescriptionUpdateMatchesTarget,
  type JobDescriptionUpdateController,
  type JobDescriptionUpdateStartCandidate,
  type JobDescriptionUpdateTarget
} from "../job-description-update-controller";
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

export type AdmittedJobDescriptionUpdate = Readonly<{
  selectedJob: SelectedJob;
  update: JobDescriptionUpdateStartCandidate;
  rawDescription: string;
  credential: ImportedSigningCredential;
  credentialRevision: number;
  apiClient: ApiClient;
  scope: JobRequestScope;
}>;

export type JobDescriptionUpdateConsequence =
  | Readonly<{ kind: "none" }>
  | Readonly<{ kind: "merge-job-snapshot"; snapshot: JobSnapshot }>;

export type JobDescriptionUpdateCoordinator = Readonly<{
  updateDescription: (
    admission: AdmittedJobDescriptionUpdate
  ) => Promise<JobDescriptionUpdateConsequence>;
}>;

export type JobDescriptionUpdateCoordinatorPorts = Readonly<{
  controller: Pick<
    JobDescriptionUpdateController,
    | "read"
    | "recordRetryMismatch"
    | "recordInvalidInput"
    | "clearResolved"
    | "beginPreparation"
    | "recordPreparationFailure"
    | "recordHandoff"
    | "recordResult"
  >;
  signedRequests: JobDescriptionUpdateSignedRequests;
  signedRequestPreparer: Readonly<{ sign: JobDescriptionUpdateSigning }>;
  runJobDescriptionUpdate: JobDescriptionUpdateRunner;
  armTabLocalRecovery: () => void;
  readSelectedJob: () => SelectedJobState;
  readCurrentTarget: () => JobDescriptionUpdateTarget | null;
  readCurrentJobScope: () => JobRequestScope | undefined;
  readCredentialAuthority: () => Readonly<{
    credential: ImportedSigningCredential | null;
    credentialRevision: number;
    credentialImportOpen: boolean;
  }>;
  readApiClient: () => ApiClient;
  credentialIsUsable: (
    credential: ImportedSigningCredential | null,
    apiOrigin: string
  ) => boolean;
}>;

const NO_CONSEQUENCE = Object.freeze({ kind: "none" as const });
const RETRY_MISMATCH_MESSAGE =
  "The earlier description is still unconfirmed. Retry that exact value or refresh Jobs before sending a different edit.";
const PORT_FAILURE_MESSAGE =
  "The API may have received the description update, but no outcome was received. The description may already have changed. Retry the same value.";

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
    readCurrentTarget,
    readCurrentJobScope,
    readCredentialAuthority,
    readApiClient,
    credentialIsUsable
  } = ports;

  async function updateDescription(
    admission: AdmittedJobDescriptionUpdate
  ): Promise<JobDescriptionUpdateConsequence> {
    if (
      controller.read() !== admission.update ||
      readSelectedJob() !== admission.selectedJob
    ) return NO_CONSEQUENCE;

    const retryAnchor = admission.update.status === "unconfirmed"
      ? admission.update
      : null;
    if (
      retryAnchor !== null &&
      (!jobDescriptionUpdateMatchesTarget(retryAnchor, readCurrentTarget()) ||
        retryAnchor.description !== admission.rawDescription)
    ) {
      controller.recordRetryMismatch(retryAnchor, RETRY_MISMATCH_MESSAGE);
      return NO_CONSEQUENCE;
    }

    let description: JobDescription;
    try {
      description = requireJobDescription(
        "Job description",
        admission.rawDescription
      );
    } catch (error) {
      recordInvalidDescription(admission, error);
      return NO_CONSEQUENCE;
    }

    if (
      retryAnchor === null &&
      description === admission.selectedJob.snapshot.description
    ) {
      if (
        admission.update.status === "saved" ||
        admission.update.status === "observed" ||
        admission.update.status === "invalid"
      ) controller.clearResolved(admission.update);
      return NO_CONSEQUENCE;
    }

    const preparing = controller.beginPreparation(admission.update, {
      apiOrigin: admission.scope.apiOrigin,
      actorRef: admission.scope.principalRef,
      projectRef: admission.scope.projectRef,
      jobRef: admission.scope.jobRef,
      description
    });
    if (preparing === undefined) return NO_CONSEQUENCE;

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
        if (!signedRequests.isCurrent(request)) return NO_CONSEQUENCE;
        const failure = controller.recordPreparationFailure(
          preparing,
          safePreparationFailure(error)
        );
        if (failure === undefined) {
          throw new Error(
            "Description preparation failure lost its active candidate."
          );
        }
        return NO_CONSEQUENCE;
      }
      if (!signedRequests.isCurrent(request)) return NO_CONSEQUENCE;
      if (!currentAuthorityMatches(admission, preparing)) {
        const failure = controller.recordPreparationFailure(
          preparing,
          retryAnchor === null
            ? "The selected Job or signing credential changed before the description update was sent. No request was sent."
            : "The selected Job or signing credential changed before the retry was sent. No request was sent."
        );
        if (failure === undefined) {
          throw new Error("Description preparation lost its active candidate.");
        }
        return NO_CONSEQUENCE;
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
        return NO_CONSEQUENCE;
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
        if (!signedRequests.isCurrent(request)) return NO_CONSEQUENCE;
        const settled = controller.recordResult(
          running,
          { kind: "unconfirmed", message: PORT_FAILURE_MESSAGE }
        );
        if (settled === undefined) {
          throw new Error("Description port failure lost its active request.");
        }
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
        return NO_CONSEQUENCE;
      }
      if (!signedRequests.isCurrent(request)) return NO_CONSEQUENCE;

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
        return NO_CONSEQUENCE;
      }
      return result.status === "success"
        ? Object.freeze({
            kind: "merge-job-snapshot" as const,
            snapshot: result.response.job
          })
        : NO_CONSEQUENCE;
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
    if (admission.update.status === "unconfirmed") {
      controller.recordRetryMismatch(admission.update, message);
      return;
    }
    controller.recordInvalidInput(admission.update, {
      jobRef: admission.scope.jobRef,
      attemptedDescription: admission.rawDescription,
      message
    });
  }

  function currentAuthorityMatches(
    admission: AdmittedJobDescriptionUpdate,
    preparing: Parameters<JobDescriptionUpdateController["recordHandoff"]>[0]
  ): boolean {
    if (controller.read() !== preparing) return false;
    const credentialAuthority = readCredentialAuthority();
    const apiClient = readApiClient();
    const currentScope = readCurrentJobScope();
    return !credentialAuthority.credentialImportOpen &&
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

  return Object.freeze({ updateDescription });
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
