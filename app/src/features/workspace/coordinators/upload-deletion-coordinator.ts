import type { WorkspaceUpdateEvent } from "../workspace-update-policy";
/** Owns deletion certainty and recovery. Cross-view removal is dispatched only after commit,
 * while evidence and controller cleanup still run independently if that consequence fails. */
import { safeSignedActionError } from "../signed-action-error";
import { redactText } from "../../../diagnostics/redaction";
import type { ApiClient } from "../../../api/client";
import { UPLOAD_DELETION_UNCONFIRMED_MESSAGE, buildUploadDeletionUrl, type runUploadDeletion, type UploadDeletionResult } from "../../../api/upload-deletion";
import type { AdmittedSigningCredential } from "../credential-session-controller";
import type { SignedRequestPreparer } from "../signed-request-preparation";
import type { SignedRequestRuntime } from "../signed-request-runtime";
import { developerRequestSnapshot, developerSnapshotFromSignedJsonMutation } from "../developer-request-evidence";
import { bodylessRequestRenderSecrets } from "../developer-request-secrets";
import { sameProjectRequestScope, type ProjectRequestScope } from "../project-request-scope";
import { sameUploadTarget, type SelectedUploadState } from "../selected-upload-state";
import type { ProjectSelectionTarget } from "../project-discovery-state";
import type { UploadDeletionController } from "../upload-deletion-controller";
import type { UploadDeletionAttempt, UploadDeletionRecovery, UploadDeletionTarget } from "../upload-deletion-state";
import { uploadOutcomeMessage } from "../operation-outcome-presentation";

type Ports = Readonly<{
  controller: UploadDeletionController; signedRequests: SignedRequestRuntime; preparer: SignedRequestPreparer;
  runUploadDeletion: typeof runUploadDeletion;
  readScope: () => ProjectRequestScope | undefined;
  readProjectSelection: () => ProjectSelectionTarget | undefined;
  readCredential: () => AdmittedSigningCredential | null;
  readSelectedUpload: () => SelectedUploadState;
  credentialIsUsable: (credential: AdmittedSigningCredential, origin: string) => boolean;
  readApiClient: () => ApiClient;
  deletionIsBlocked: (target: UploadDeletionTarget) => boolean;
  armTabLocalRecovery: () => void;
  onUpdateEvent: (event: WorkspaceUpdateEvent) => void;
  reportOutcome: (message: string, tone: "success" | "error") => void;
}>;

/** Create explicit deletion/retry commands. Confirmed view effects may fail independently;
 * request release and committed-controller cleanup still belong to this coordinator. */
export function createUploadDeletionCoordinator(ports: Ports) {
  const { controller, signedRequests } = ports;
  function throwFailures(failures: readonly unknown[], message: string): void {
    if (failures.length === 1) throw failures[0];
    if (failures.length > 1) throw new AggregateError(failures, message);
  }
  function report(target: UploadDeletionTarget, message: string, tone: "success" | "error"): void {
    ports.reportOutcome(uploadOutcomeMessage(target.upload.uploadRef, message), tone);
  }
  function reportRecovery(recovery: UploadDeletionRecovery | undefined): void {
    if (recovery !== undefined) report(recovery.target, recovery.message, "error");
  }
  function credentialFor(scope: ProjectRequestScope): AdmittedSigningCredential | undefined {
    const current = ports.readScope();
    const credential = ports.readCredential();
    return current !== undefined && sameProjectRequestScope(current, scope) && credential !== null &&
      credential.principalRef === scope.principalRef && ports.readApiClient().origin === scope.apiOrigin &&
      ports.credentialIsUsable(credential, scope.apiOrigin) ? credential : undefined;
  }
  function observed(target: UploadDeletionTarget): boolean {
    const selected = ports.readSelectedUpload();
    return selected.status === "success" && selected.upload === target.upload &&
      sameUploadTarget(selected.target, { scope: target.scope, uploadRef: target.upload.uploadRef });
  }
  async function execute(preparing: UploadDeletionAttempt, credential: AdmittedSigningCredential,
    projectSelection: ProjectSelectionTarget | undefined): Promise<void> {
    if (!controller.owns(preparing)) return;
    if (ports.readProjectSelection() !== projectSelection) { reportRecovery(controller.interrupt()); return; }
    const request = signedRequests.begin("upload-deletion");
    let attempt = preparing;
    let snapshot: ReturnType<typeof developerRequestSnapshot<"upload-deletion">> | undefined;
    const { scope, upload } = preparing.target;
    const secrets = bodylessRequestRenderSecrets(credential.credentialId, [upload.uploadRef, encodeURIComponent(upload.uploadRef)]);
    try {
      let signedRequest: Awaited<ReturnType<SignedRequestPreparer["delete"]>>;
      try {
        signedRequest = await ports.preparer.delete({ credential, expectedApiOrigin: scope.apiOrigin,
          url: buildUploadDeletionUrl(ports.readApiClient(), upload.uploadRef) });
        if (!controller.owns(attempt) || !signedRequests.isCurrent(request)) return;
        if (ports.readProjectSelection() !== projectSelection || credentialFor(scope) !== credential || ports.deletionIsBlocked(attempt.target) ||
          (attempt.resume === "initial" && !observed(attempt.target))) {
          reportRecovery(controller.interrupt());
          return;
        }
        snapshot = developerRequestSnapshot({ owner: "upload-deletion", method: "DELETE", url: signedRequest.url,
          headers: signedRequest.headers, secrets });
        ports.armTabLocalRecovery();
        if (!signedRequests.publishHandoff(snapshot, request)) { reportRecovery(controller.interrupt()); return; }
      } catch (cause) {
        if (!controller.owns(attempt) || !signedRequests.isCurrent(request)) return;
        const message = `${redactText(safeSignedActionError(cause, "Could not prepare Upload deletion."), secrets)} No request was sent.`;
        if (attempt.resume === "unconfirmed") {
          reportRecovery(controller.recover(attempt, `${message} The earlier deletion remains unconfirmed.`));
        } else {
          controller.clear(attempt);
          report(attempt.target, message, "error");
        }
        if (snapshot !== undefined) signedRequests.publishSettlement({ ...snapshot,
          outcome: { kind: "client", cause: "port-failure", message } }, request);
        return;
      }
      const running = controller.handoff(attempt);
      if (running === undefined) return;
      attempt = running;
      let result: UploadDeletionResult;
      try {
        result = await ports.runUploadDeletion({ signedRequest, uploadRef: upload.uploadRef,
          expectedApiOrigin: scope.apiOrigin, signal: request.lease.signal });
      } catch {
        result = { status: "unconfirmed", message: UPLOAD_DELETION_UNCONFIRMED_MESSAGE };
      }
      if (!controller.owns(attempt) || !signedRequests.isCurrent(request)) return;
      const currentScope = ports.readScope();
      if (currentScope === undefined || !sameProjectRequestScope(scope, currentScope)) { reportRecovery(controller.interrupt()); return; }

      if (result.status !== "committed") result = { ...result, message: redactText(result.message, secrets) };

      if (result.status === "committed") {
        const committed = controller.commit(attempt);
        if (committed === undefined) return;
        const failures: unknown[] = [...committed.failures];
        try {
          signedRequests.publishSettlement({ ...snapshot,
            ...developerSnapshotFromSignedJsonMutation({ status: "success", httpStatus: result.httpStatus }, secrets) }, request);
        } catch (cause) { failures.push(cause); }
        try { ports.onUpdateEvent({ kind: "upload-deleted", target: attempt.target, projectSelection }); }
        catch (cause) { failures.push(cause); }
        try { controller.clear(committed.state); }
        catch (cause) { failures.push(cause); }
        throwFailures(failures, "Could not complete all confirmed Upload deletion follow-ups.");
        return;
      }

      // API certainty is settled before diagnostics or local follow-up can fail.
      let recovery: UploadDeletionRecovery | undefined;
      try {
        if (result.status === "unconfirmed" || (result.status === "rejected" && attempt.resume === "unconfirmed")) {
          recovery = controller.recover(attempt, result.status === "rejected"
            ? `The earlier deletion remains unconfirmed. ${result.message}` : result.message, result.retry);
        } else {
          controller.clear(attempt);
        }
        signedRequests.publishSettlement({ ...snapshot,
          ...developerSnapshotFromSignedJsonMutation(result, secrets) }, request);
      } finally {
        if (result.status === "rejected" && attempt.resume === "initial") {
          report(attempt.target, result.message, "error");
        } else {
          reportRecovery(recovery);
        }
      }
    } finally { signedRequests.release(request); }
  }

  return {
    start: (target: UploadDeletionTarget) => {
      const credential = credentialFor(target.scope);
      if (credential === undefined || ports.deletionIsBlocked(target) || !observed(target)) return;
      const projectSelection = ports.readProjectSelection();
      const attempt = controller.begin(target);
      return attempt === undefined ? undefined : execute(attempt, credential, projectSelection);
    },
    retry: (candidate: UploadDeletionRecovery) => {
      const scope = ports.readScope();
      if (scope === undefined || ports.deletionIsBlocked(candidate.target)) return;
      const credential = credentialFor(scope);
      if (credential === undefined) return;
      const projectSelection = ports.readProjectSelection();
      const attempt = controller.retry(candidate, scope);
      return attempt === undefined ? undefined : execute(attempt, credential, projectSelection);
    },
    interrupt: (candidate: UploadDeletionAttempt) => {
      if (!controller.owns(candidate)) return;
      signedRequests.cancel("upload-deletion");
      reportRecovery(controller.interrupt());
    },
    discard: (candidate: UploadDeletionRecovery) => controller.clear(candidate)
  };
}
