/** Deletes one observed Project Upload while retaining the original target after an uncertain handoff. */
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
import { sameUploadTarget, type SelectedUploadTarget, type SelectedUploadState } from "../selected-upload-state";
import type { UploadDeletionController } from "../upload-deletion-controller";
import type { UploadDeletionAttempt, UploadDeletionRecovery, UploadDeletionTarget } from "../upload-deletion-state";
import { uploadOutcomeMessage } from "../operation-outcome-presentation";

type Ports = Readonly<{
  controller: UploadDeletionController; signedRequests: SignedRequestRuntime; preparer: SignedRequestPreparer;
  runUploadDeletion: typeof runUploadDeletion;
  readScope: () => ProjectRequestScope | undefined;
  readCredential: () => AdmittedSigningCredential | null;
  readSelectedUpload: () => SelectedUploadState;
  deleted: (target: SelectedUploadTarget) => void;
  credentialIsUsable: (credential: AdmittedSigningCredential, origin: string) => boolean;
  readApiClient: () => ApiClient;
  deletionIsBlocked: (target: UploadDeletionTarget) => boolean;
  armTabLocalRecovery: () => void;
  refreshUploads: (scope: ProjectRequestScope) => void;
  reportOutcome: (message: string, tone: "success" | "error") => void;
}>;

export function createUploadDeletionCoordinator(ports: Ports) {
  const { controller, signedRequests } = ports;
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
  async function execute(preparing: UploadDeletionAttempt, credential: AdmittedSigningCredential): Promise<void> {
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
        if (credentialFor(scope) !== credential || ports.deletionIsBlocked(attempt.target) ||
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
          ...developerSnapshotFromSignedJsonMutation(result.status === "committed"
            ? { status: "success", httpStatus: result.httpStatus } : result, secrets) }, request);
      } finally {
        if (result.status === "committed") {
          reportCommittedDeletion(attempt.target);
        } else if (result.status === "rejected" && attempt.resume === "initial") {
          report(attempt.target, result.message, "error");
        } else {
          reportRecovery(recovery);
        }
      }
    } finally { signedRequests.release(request); }
  }
  function reportCommittedDeletion(target: UploadDeletionTarget): void {
    try { ports.deleted({ scope: target.scope, uploadRef: target.upload.uploadRef }); }
    finally {
      try { ports.refreshUploads(target.scope); }
      catch (cause) {
        report(target, "Upload deleted, but the Uploads list could not refresh.", "error");
        throw cause;
      }
      report(target, "Deleted.", "success");
    }
  }

  return {
    start: (target: UploadDeletionTarget) => {
      const credential = credentialFor(target.scope);
      if (credential === undefined || ports.deletionIsBlocked(target) || !observed(target)) return;
      const attempt = controller.begin(target);
      return attempt === undefined ? undefined : execute(attempt, credential);
    },
    retry: (candidate: UploadDeletionRecovery) => {
      const scope = ports.readScope();
      if (scope === undefined || ports.deletionIsBlocked(candidate.target)) return;
      const credential = credentialFor(scope);
      if (credential === undefined) return;
      const attempt = controller.retry(candidate, scope);
      return attempt === undefined ? undefined : execute(attempt, credential);
    },
    interrupt: (candidate: UploadDeletionAttempt) => {
      if (!controller.owns(candidate)) return;
      signedRequests.cancel("upload-deletion");
      reportRecovery(controller.interrupt());
    },
    discard: (candidate: UploadDeletionRecovery) => controller.clear(candidate)
  };
}
