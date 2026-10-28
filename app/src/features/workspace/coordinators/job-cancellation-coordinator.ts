import type { ApiClient } from "../../../api/client";
import {
  buildJobCancellationUrl,
  type JobCancellationResult,
  type SignedJobCancellationRequest
} from "../../../api/job-cancellation";
import type { Rfc9421SignedRequest } from "../../../auth/rfc9421-signing";
import type { ImportedSigningCredential } from "../../../auth/client-signing-credential";
import { RequestInputError } from "../../../api/request-input-error";
import {
  developerRequestSnapshot,
  developerSnapshotFromJobCancellationResult,
  type JobCancellationDeveloperSnapshot
} from "../developer-request-evidence";
import { bodylessRequestRenderSecrets } from "../developer-request-secrets";
import {
  type JobCancellationController,
  type JobCancellationContext,
  type JobCancellationTarget
} from "../job-cancellation-controller";
import {
  jobCancellationProjectScope,
  type JobCancellationNotTracked,
  type JobCancellationPreparing,
  type JobCancellationRunning,
  type JobCancellationState
} from "../job-cancellation-state";
import type { JobListState } from "../job-list-state";
import {
  sameProjectRequestScope,
  type ProjectRequestScope
} from "../project-request-scope";
import type { SignedBodylessInput } from "../signed-request-preparation";
import type { SignedRequestRun } from "../signed-request-runtime";

type JobCancellationRunner = (
  request: SignedJobCancellationRequest
) => Promise<JobCancellationResult>;
type JobCancellationRequestRun = SignedRequestRun<"job-cancellation">;
type JobCancellationSigning = (
  input: SignedBodylessInput
) => Promise<Rfc9421SignedRequest<"PUT", undefined>>;
type JobCancellationSignedRequests = Readonly<{
  begin: () => JobCancellationRequestRun;
  cancelCurrent: () => void;
  isCurrent: (request: JobCancellationRequestRun) => boolean;
  release: (request: JobCancellationRequestRun) => void;
  publishHandoff: (
    snapshot: JobCancellationDeveloperSnapshot,
    request: JobCancellationRequestRun
  ) => boolean;
  publishSettlement: (
    snapshot: JobCancellationDeveloperSnapshot,
    request: JobCancellationRequestRun
  ) => boolean;
}>;

type ConfirmingCancellation = Extract<
  JobCancellationState,
  { status: "confirming" }
>;
type UnconfirmedCancellation = Extract<
  JobCancellationState,
  { status: "unconfirmed" }
>;

export type JobCancellationConsequence =
  | Readonly<{ kind: "none" }>
  | Readonly<{
      kind: "merge-job-snapshot";
      scope: ProjectRequestScope;
      snapshot: import("../../../api/job-snapshot").JobSnapshot;
    }>;

export type JobCancellationCoordinator = Readonly<{
  begin: (target: JobCancellationTarget) => boolean;
  keep: (candidate: ConfirmingCancellation) => boolean;
  confirmExact: (
    candidate: ConfirmingCancellation
  ) => Promise<JobCancellationConsequence> | undefined;
  retryExact: (
    candidate: UnconfirmedCancellation
  ) => Promise<JobCancellationConsequence> | undefined;
  cancelPreparation: (candidate: JobCancellationPreparing) => boolean;
  stopWaiting: (candidate: JobCancellationRunning) => boolean;
  pause: (candidate: UnconfirmedCancellation) => boolean;
  acceptObserved: (candidate: UnconfirmedCancellation) => boolean;
  resume: (candidate: JobCancellationNotTracked) => boolean;
  discard: (candidate: JobCancellationNotTracked) => boolean;
  reconcileStopped: () => void;
}>;

export type JobCancellationCoordinatorPorts = Readonly<{
  controller: Pick<
    JobCancellationController,
    | "read"
    | "begin"
    | "prepare"
    | "prepareRetry"
    | "dismissConfirmation"
    | "recordPreparationFailure"
    | "cancelPreparation"
    | "admitPrepared"
    | "recordHandoff"
    | "recordResult"
    | "recordPortFailure"
    | "stopWaiting"
    | "stopTracking"
    | "acceptObservedCancellation"
    | "resumeTracking"
    | "discardRecovery"
    | "reconcileStopped"
  >;
  signedRequests: JobCancellationSignedRequests;
  signedRequestPreparer: Readonly<{ sign: JobCancellationSigning }>;
  runJobCancellation: JobCancellationRunner;
  armTabLocalRecovery: () => void;
  reportDefinitiveFailure: (message: string) => void;
  readContext: () => JobCancellationContext;
  readJobList: () => JobListState;
  readCredentialAuthority: () => Readonly<{
    credential: ImportedSigningCredential | null;
    credentialRevision: number;
  }>;
  readApiClient: () => ApiClient;
  credentialIsUsable: (
    credential: ImportedSigningCredential | null,
    apiOrigin: string
  ) => boolean;
}>;

const NO_CONSEQUENCE = Object.freeze({ kind: "none" as const });
const PORT_FAILURE_MESSAGE =
  "The API may have received the cancellation, but no outcome was received. The Job may already be cancelled.";

export function createJobCancellationCoordinator(
  ports: JobCancellationCoordinatorPorts
): JobCancellationCoordinator {
  const {
    controller,
    signedRequests,
    signedRequestPreparer,
    runJobCancellation,
    armTabLocalRecovery,
    reportDefinitiveFailure,
    readContext,
    readJobList,
    readCredentialAuthority,
    readApiClient,
    credentialIsUsable
  } = ports;

  function begin(target: JobCancellationTarget): boolean {
    return controller.begin(readContext(), target) !== undefined;
  }

  function keep(candidate: ConfirmingCancellation): boolean {
    return controller.dismissConfirmation(candidate) !== undefined;
  }

  function confirmExact(candidate: ConfirmingCancellation) {
    if (controller.read() !== candidate) return undefined;
    const preparing = controller.prepare(readContext());
    return preparing === undefined ? undefined : execute(preparing);
  }

  function retryExact(candidate: UnconfirmedCancellation) {
    if (controller.read() !== candidate) return undefined;
    const preparing = controller.prepareRetry(readContext());
    return preparing === undefined ? undefined : execute(preparing);
  }

  function cancelPreparation(
    candidate: JobCancellationPreparing
  ): boolean {
    if (controller.cancelPreparation(candidate) === undefined) return false;
    signedRequests.cancelCurrent();
    return true;
  }

  function stopWaiting(candidate: JobCancellationRunning): boolean {
    if (controller.stopWaiting(candidate) === undefined) return false;
    signedRequests.cancelCurrent();
    return true;
  }

  function pause(candidate: UnconfirmedCancellation): boolean {
    return controller.stopTracking(candidate) !== undefined;
  }

  function acceptObserved(candidate: UnconfirmedCancellation): boolean {
    return controller.acceptObservedCancellation(
      candidate,
      readContext(),
      readJobList()
    ) !== undefined;
  }

  function resume(candidate: JobCancellationNotTracked): boolean {
    const context = readContext();
    return controller.resumeTracking(candidate, {
      apiOrigin: context.apiOrigin,
      actorRef: context.actorRef,
      credentialImportRunning: context.credentialImportRunning
    }) !== undefined;
  }

  function discard(candidate: JobCancellationNotTracked): boolean {
    return controller.discardRecovery(candidate) !== undefined;
  }

  function reconcileStopped(): void {
    controller.reconcileStopped(readContext(), readJobList());
  }

  async function execute(
    preparing: JobCancellationPreparing
  ): Promise<JobCancellationConsequence> {
    const credentialAuthority = readCredentialAuthority();
    const credential = credentialAuthority.credential;
    const apiClient = readApiClient();
    const projectScope = readContext().scope;
    const immediateFailure = immediateAuthorityFailure(
      preparing,
      credentialAuthority,
      apiClient,
      projectScope,
      credentialIsUsable
    );
    if (immediateFailure !== null) {
      const failed = controller.recordPreparationFailure(preparing, immediateFailure);
      if (failed?.status === "invalid" || failed?.status === "rejected") {
        reportDefinitiveFailure(failed.message);
      }
      return NO_CONSEQUENCE;
    }
    if (credential === null || projectScope === undefined) {
      throw new Error("Admitted cancellation authority was not retained.");
    }

    const request = signedRequests.begin();
    try {
      const renderSecrets = bodylessRequestRenderSecrets(
        credential.credentialId,
        [preparing.jobRef]
      );
      let signedRequest;
      try {
        signedRequest = await signedRequestPreparer.sign({
          credential,
          url: buildJobCancellationUrl(apiClient, preparing.jobRef),
          expectedApiOrigin: preparing.apiOrigin
        });
      } catch (error) {
        if (!signedRequests.isCurrent(request)) return NO_CONSEQUENCE;
        const failed = controller.recordPreparationFailure(
          preparing,
          signingFailureMessages(error)
        );
        if (failed?.status === "invalid" || failed?.status === "rejected") {
          reportDefinitiveFailure(failed.message);
        }
        return NO_CONSEQUENCE;
      }

      if (!signedRequests.isCurrent(request)) return NO_CONSEQUENCE;
      if (!currentAuthorityMatches(
          preparing,
          credential,
          credentialAuthority.credentialRevision,
          apiClient.origin
        )) {
        const failed = controller.recordPreparationFailure(
          preparing,
          preHandoffFailureMessages()
        );
        if (failed?.status === "invalid" || failed?.status === "rejected") {
          reportDefinitiveFailure(failed.message);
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
      if (running === undefined) return NO_CONSEQUENCE;
      if (!signedRequests.publishHandoff(requestSnapshot, request)) {
        return NO_CONSEQUENCE;
      }
      armTabLocalRecovery();

      let result: JobCancellationResult;
      try {
        result = await runJobCancellation({
          signedRequest,
          expectedApiOrigin: preparing.apiOrigin,
          expectedJob: preparing.expectedJob,
          signal: request.lease.signal
        });
      } catch {
        return settlePortFailure(running, requestSnapshot, request);
      }

      if (!signedRequests.isCurrent(request)) return NO_CONSEQUENCE;
      const settled = controller.recordResult(running, result);
      if (settled === undefined) {
        throw new Error("Job cancellation lost its active running attempt.");
      }
      const settledSnapshot = {
        ...requestSnapshot,
        ...developerSnapshotFromJobCancellationResult(
          result,
          renderSecrets
        )
      };
      if (!signedRequests.publishSettlement(settledSnapshot, request)) {
        return NO_CONSEQUENCE;
      }
      if (settled.status === "rejected") {
        reportDefinitiveFailure(settled.message);
      }
      return settled.status === "committed"
        ? Object.freeze({
            kind: "merge-job-snapshot" as const,
            scope: jobCancellationProjectScope(settled),
            snapshot: settled.response.job
          })
        : NO_CONSEQUENCE;
    } finally {
      signedRequests.release(request);
    }
  }

  function currentAuthorityMatches(
    preparing: JobCancellationPreparing,
    credential: ImportedSigningCredential,
    credentialRevision: number,
    apiOrigin: string
  ): boolean {
    const context = readContext();
    const currentCredential = readCredentialAuthority();
    return controller.admitPrepared(context, preparing) === preparing &&
      !context.credentialImportRunning &&
      readApiClient().origin === apiOrigin &&
      currentCredential.credential === credential &&
      currentCredential.credentialRevision === credentialRevision &&
      currentCredential.credentialRevision === preparing.credentialRevision &&
      currentCredential.credential?.principalRef === preparing.actorRef &&
      context.actorRef === preparing.actorRef &&
      context.apiOrigin === apiOrigin &&
      credentialIsUsable(currentCredential.credential, apiOrigin) &&
      context.scope !== undefined &&
      sameProjectRequestScope(
        context.scope,
        jobCancellationProjectScope(preparing)
      );
  }

  function settlePortFailure(
    running: JobCancellationRunning,
    requestSnapshot: JobCancellationDeveloperSnapshot,
    request: SignedRequestRun<"job-cancellation">
  ): JobCancellationConsequence {
    if (!signedRequests.isCurrent(request)) return NO_CONSEQUENCE;
    const settled = controller.recordPortFailure(running);
    if (settled === undefined) {
      throw new Error("Job cancellation lost its active running attempt.");
    }
    signedRequests.publishSettlement(
      {
        ...requestSnapshot,
        outcome: {
          kind: "client",
          cause: "port-failure",
          message: PORT_FAILURE_MESSAGE
        }
      },
      request
    );
    return NO_CONSEQUENCE;
  }

  return Object.freeze({
    begin,
    keep,
    confirmExact,
    retryExact,
    cancelPreparation,
    stopWaiting,
    pause,
    acceptObserved,
    resume,
    discard,
    reconcileStopped
  });
}

function immediateAuthorityFailure(
  preparing: JobCancellationPreparing,
  credentialAuthority: Readonly<{
    credential: ImportedSigningCredential | null;
    credentialRevision: number;
  }>,
  apiClient: ApiClient,
  projectScope: ProjectRequestScope | undefined,
  credentialIsUsable: (
    credential: ImportedSigningCredential | null,
    apiOrigin: string
  ) => boolean
): Readonly<{ initial: string; retry: string }> | null {
  if (preparing.apiOrigin !== apiClient.origin) {
    return {
      initial: "The API origin changed. Refresh Jobs before starting a new cancellation.",
      retry: "The earlier cancellation remains unconfirmed. Restore its API origin before retrying."
    };
  }
  if (
    credentialAuthority.credential === null ||
    !credentialIsUsable(credentialAuthority.credential, apiClient.origin)
  ) {
    return {
      initial: "Import a valid signing credential before cancelling a Job.",
      retry: "The earlier cancellation remains unconfirmed. Import its signing credential under an HTTPS API origin before retrying."
    };
  }
  if (credentialAuthority.credential.principalRef !== preparing.actorRef) {
    return {
      initial: "The signing credential changed before cancellation. No request was sent. Start again with the current credential.",
      retry: `The earlier cancellation remains unconfirmed. Import a credential for ${preparing.actorRef} before retrying.`
    };
  }
  if (
    credentialAuthority.credentialRevision !== preparing.credentialRevision ||
    projectScope === undefined ||
    !sameProjectRequestScope(
      projectScope,
      jobCancellationProjectScope(preparing)
    )
  ) {
    return {
      initial: "The selected Job changed before cancellation. No request was sent. Refresh jobs and start again.",
      retry: "The earlier cancellation remains unconfirmed. Restore its Project and signing principal before retrying."
    };
  }
  return null;
}

function signingFailureMessages(
  error: unknown
): Readonly<{ initial: string; retry: string }> {
  return {
    initial: error instanceof RequestInputError
      ? error.message
      : "Cancellation could not be prepared. No request was sent.",
    retry: "The earlier cancellation remains unconfirmed; its retry could not be prepared."
  };
}

/**
 * @displayWhen Selection or signing context changes before cancellation handoff.
 * @evidence No new cancellation request was sent; a retry still retains any uncertainty from the earlier request.
 */
function preHandoffFailureMessages(): Readonly<{
  initial: string;
  retry: string;
}> {
  return {
    initial: "The selected Job or signing credential changed, or a credential import started, before the cancellation was sent. No request was sent. Refresh jobs and start again.",
    retry: "The earlier cancellation remains unconfirmed. Its retry was not sent because the selected Job or signing credential changed, or a credential import started."
  };
}
