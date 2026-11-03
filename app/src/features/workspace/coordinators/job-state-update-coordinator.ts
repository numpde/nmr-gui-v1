/** Owns state-update certainty and reports the committed snapshot without choosing its refresh effects. */
import type { WorkspaceUpdateEvent } from "../workspace-update-policy";
import type { JobSelectionTarget } from "../job-request-scope";
import type { ApiClient } from "../../../api/client";
import {
  buildJobStateUpdateUrl,
  buildUnsignedJobStateUpdateBody,
  type JobStateUpdateResult,
  type SignedJobStateUpdateRequest
} from "../../../api/job-state-update";
import { problemSummary } from "../../../api/problem-response";
import type { ImportedSigningCredential } from "../../../auth/client-signing-credential";
import type { Rfc9421SignedRequest } from "../../../auth/rfc9421-signing";
import { redactText } from "../../../diagnostics/redaction";
import {
  developerRequestSnapshot,
  developerSnapshotFromJobStateUpdateResult,
  type JobStateUpdateDeveloperSnapshot
} from "../developer-request-evidence";
import { jsonRequestRenderSecrets } from "../developer-request-secrets";
import type { JobStateUpdateController } from "../job-state-update-controller";
import {
  type JobStateUpdateDismissible,
  type JobStateUpdatePreparing,
  type JobStateUpdateRunning,
  type JobStateUpdateSettlement
} from "../job-state-update-workflow";
import { sameJobRequestScope, type JobRequestScope } from "../job-request-scope";
import type { SelectedJob, SelectedJobState } from "../selected-job-state";
import type { SignedRequestRun } from "../signed-request-runtime";
import type { SignedJsonInput } from "../signed-request-preparation";
import { safeSignedActionError } from "../signed-action-error";

type RequestRun = SignedRequestRun<"job-state-update">;

export type JobStateUpdateCoordinator = Readonly<{
  updateExact: (candidate: SelectedJob) => void;
  cancelPreparation: (candidate: JobStateUpdatePreparing) => boolean;
  stopWaiting: (candidate: JobStateUpdateRunning) => boolean;
  discard: (candidate: JobStateUpdateDismissible) => boolean;
}>;

export type JobStateUpdateCoordinatorPorts = Readonly<{
  controller: Pick<
    JobStateUpdateController,
    | "read"
    | "begin"
    | "handOff"
    | "failPreparation"
    | "settle"
    | "cancelPreparation"
    | "stopWaiting"
    | "discard"
  >;
  signedRequests: Readonly<{
    begin: () => RequestRun;
    cancelCurrent: () => void;
    isCurrent: (request: RequestRun) => boolean;
    release: (request: RequestRun) => void;
    publishHandoff: (
      snapshot: JobStateUpdateDeveloperSnapshot,
      request: RequestRun
    ) => boolean;
    publishSettlement: (
      snapshot: JobStateUpdateDeveloperSnapshot,
      request: RequestRun
    ) => boolean;
  }>;
  signedRequestPreparer: Readonly<{
    sign: (input: Omit<SignedJsonInput<"PUT">, "method">) =>
      Promise<Rfc9421SignedRequest<"PUT", string>>;
  }>;
  runJobStateUpdate: (
    request: SignedJobStateUpdateRequest
  ) => Promise<JobStateUpdateResult>;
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
  onUpdateEvent: (event: WorkspaceUpdateEvent) => void;
  reportCommitted: (state: JobStateUpdatePreparing["desiredState"]) => void;
  reportDefinitiveFailure: (
    state: JobStateUpdatePreparing["desiredState"],
    message: string
  ) => void;

}>;

const STOPPED_WAITING_MESSAGE =
  "The GUI stopped waiting after the Job-state update was sent. Refresh the Job before deciding whether to send another update.";

/** Create exact-selection update commands; emit the accepted snapshot after settlement,
 * leaving merge and watch decisions to the shared policy. */
export function createJobStateUpdateCoordinator(
  ports: JobStateUpdateCoordinatorPorts
): JobStateUpdateCoordinator {
  function updateExact(candidate: SelectedJob): void {
    if (
      ports.readSelectedJob() !== candidate ||
      candidate.observation !== "current"
    ) return;
    const scope = ports.readCurrentJobScope();
    if (scope === undefined || !sameJobRequestScope(scope, {
      ...candidate.target.scope,
      jobRef: candidate.target.selection
    })) return;
    const preparing = ports.controller.begin(
      scope,
      candidate.snapshot
    );
    if (preparing !== undefined) void execute(preparing, candidate.target);
  }

  function cancelPreparation(candidate: JobStateUpdatePreparing): boolean {
    if (ports.controller.read() !== candidate) return false;
    ports.signedRequests.cancelCurrent();
    return ports.controller.cancelPreparation(candidate) !== undefined;
  }

  function stopWaiting(candidate: JobStateUpdateRunning): boolean {
    if (ports.controller.read() !== candidate) return false;
    ports.signedRequests.cancelCurrent();
    return ports.controller.stopWaiting(
      candidate,
      STOPPED_WAITING_MESSAGE
    ) !== undefined;
  }

  function discard(candidate: JobStateUpdateDismissible): boolean {
    return ports.controller.discard(candidate) !== undefined;
  }

  async function execute(preparing: JobStateUpdatePreparing, target: JobSelectionTarget): Promise<void> {
    const authority = ports.readCredentialAuthority();
    const apiClient = ports.readApiClient();
    if (
      authority.credential === null ||
      authority.credentialRevision !== preparing.scope.credentialRevision ||
      apiClient.origin !== preparing.scope.apiOrigin ||
      !ports.credentialIsUsable(authority.credential, preparing.scope.apiOrigin)
    ) {
      ports.controller.cancelPreparation(preparing);
      return;
    }
    const request = ports.signedRequests.begin();
    const body = buildUnsignedJobStateUpdateBody(preparing.desiredState);
    const secrets = jsonRequestRenderSecrets(
      authority.credential.credentialId,
      [preparing.scope.jobRef],
      body
    );
    try {
      let signedRequest: Rfc9421SignedRequest<"PUT", string>;
      try {
        signedRequest = await ports.signedRequestPreparer.sign({
          credential: authority.credential,
          url: buildJobStateUpdateUrl(apiClient, {
            jobRef: preparing.scope.jobRef
          }),
          body,
          expectedApiOrigin: preparing.scope.apiOrigin
        });
      } catch (error) {
        if (!ownsPreparation(preparing, authority.credential, request)) {
          ports.controller.cancelPreparation(preparing);
          return;
        }
        const failed = ports.controller.failPreparation(
          preparing,
          safeSignedActionError(error, "Job-state update could not be signed.")
        );
        if (failed?.status === "failed") {
          ports.reportDefinitiveFailure(preparing.desiredState, failed.message);
        }
        return;
      }
      if (!ownsPreparation(preparing, authority.credential, request)) {
        ports.controller.cancelPreparation(preparing);
        return;
      }
      const snapshot = developerRequestSnapshot({
        owner: "job-state-update",
        method: "PUT",
        url: signedRequest.url,
        headers: signedRequest.headers,
        secrets
      });
      const running = ports.controller.handOff(preparing);
      if (running === undefined) return;
      if (!ports.signedRequests.publishHandoff(snapshot, request)) return;
      ports.armTabLocalRecovery();
      let result: JobStateUpdateResult;
      try {
        result = await ports.runJobStateUpdate({
          signedRequest,
          expectedApiOrigin: preparing.scope.apiOrigin,
          signal: request.lease.signal,
          expectedJob: preparing.expectedJob
        });
      } catch {
        settleUnconfirmed(running, snapshot, request, STOPPED_WAITING_MESSAGE);
        return;
      }
      if (!ports.signedRequests.isCurrent(request)) return;
      const semantic = workflowResult(result, secrets);
      const settled = ports.controller.settle(running, semantic);
      if (settled === undefined) return;
      if (!ports.signedRequests.publishSettlement({
        ...snapshot,
        ...developerSnapshotFromJobStateUpdateResult(result, secrets)
      }, request)) return;
      if (result.status === "committed") {
        ports.onUpdateEvent({ kind: "job-state-committed", scope: running.scope, snapshot: result.response.job, target });
        ports.reportCommitted(running.desiredState);
      } else if (settled.status === "failed") {
        ports.reportDefinitiveFailure(running.desiredState, settled.message);
      }
    } finally {
      ports.signedRequests.release(request);
    }
  }

  function ownsPreparation(
    preparing: JobStateUpdatePreparing,
    credential: ImportedSigningCredential,
    request: RequestRun
  ): boolean {
    const currentScope = ports.readCurrentJobScope();
    const selected = ports.readSelectedJob();
    const authority = ports.readCredentialAuthority();
    return ports.signedRequests.isCurrent(request) &&
      ports.controller.read() === preparing &&
      authority.credential === credential &&
      authority.credentialRevision === preparing.scope.credentialRevision &&
      currentScope !== undefined &&
      sameJobRequestScope(currentScope, preparing.scope) &&
      selected !== undefined &&
      selected.observation === "current" &&
      selected.target.selection === preparing.scope.jobRef &&
      ports.readApiClient().origin === preparing.scope.apiOrigin &&
      ports.credentialIsUsable(credential, preparing.scope.apiOrigin);
  }

  function settleUnconfirmed(
    running: JobStateUpdateRunning,
    snapshot: JobStateUpdateDeveloperSnapshot,
    request: RequestRun,
    message: string
  ): void {
    if (!ports.signedRequests.isCurrent(request)) return;
    const unconfirmed = ports.controller.settle(running, {
      status: "unconfirmed",
      message
    });
    if (unconfirmed === undefined) return;
    ports.signedRequests.publishSettlement({
      ...snapshot,
      outcome: { kind: "client", cause: "port-failure", message }
    }, request);
  }

  return Object.freeze({
    updateExact,
    cancelPreparation,
    stopWaiting,
    discard
  });
}

function workflowResult(
  result: JobStateUpdateResult,
  secrets: readonly string[]
): JobStateUpdateSettlement {
  if (result.status === "committed") return { status: "committed" };
  if (result.status === "rejected") {
    return {
      status: "rejected",
      message: redactText(problemSummary(result.problem), secrets)
    };
  }
  return {
    status: "unconfirmed",
    message: redactText(result.message, secrets)
  };
}
