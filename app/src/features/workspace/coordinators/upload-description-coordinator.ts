import { uploadDescriptionIssue } from "../upload-description-input";
import type { Rfc9421SignedRequest } from "../../../auth/rfc9421-signing";
/** Signs one explicit description replacement and retains uncertainty after handoff. */
import type { ApiClient } from "../../../api/client";
import { buildUploadReadUrl } from "../../../api/upload-read";
import type { runUploadDescriptionUpdate, UploadDescriptionUpdateResult } from "../../../api/upload-description-update";
import type { UploadMetadata } from "../../../api/upload-metadata";
import type { AdmittedSigningCredential } from "../credential-session-controller";
import { sameProjectRequestScope, type ProjectRequestScope } from "../project-request-scope";
import { sameUploadTarget, type SelectedUploadState, type SelectedUploadTarget } from "../selected-upload-state";
import type { UploadDescriptionController } from "../upload-description-controller";
import { uploadDescriptionIsActive, type UploadDescriptionAttempt } from "../upload-description-state";
import type { SignedRequestPreparer } from "../signed-request-preparation";
import type { SignedRequestRuntime } from "../signed-request-runtime";
import { developerRequestSnapshot, developerSnapshotFromSignedJsonMutation } from "../developer-request-evidence";
import { jsonRequestRenderSecrets } from "../developer-request-secrets";
import { redactText } from "../../../diagnostics/redaction";
import { uploadOutcomeMessage } from "../operation-outcome-presentation";

export function createUploadDescriptionCoordinator(ports: Readonly<{
  controller: UploadDescriptionController; signedRequests: SignedRequestRuntime; preparer: SignedRequestPreparer;
  runUploadDescriptionUpdate: typeof runUploadDescriptionUpdate;
  readScope: () => ProjectRequestScope | undefined; readSelected: () => SelectedUploadState;
  readCredential: () => AdmittedSigningCredential | null;
  credentialIsUsable: (credential: AdmittedSigningCredential, origin: string) => boolean;
  readApiClient: () => ApiClient; blocked: (target: SelectedUploadTarget) => boolean;
  armTabLocalRecovery: () => void;
  requireRefresh: (target: SelectedUploadTarget) => void;
  acceptMetadata: (target: SelectedUploadTarget, upload: UploadMetadata) => void;
  refreshUploads: (scope: ProjectRequestScope) => void; reportOutcome: (message: string, tone: "success" | "error") => void;
}>) {
  const { controller, signedRequests } = ports;
  function credentialFor(target: SelectedUploadTarget) {
    const scope = ports.readScope();
    const credential = ports.readCredential();
    return scope !== undefined && sameProjectRequestScope(scope, target.scope) && credential !== null &&
      credential.principalRef === scope.principalRef && ports.credentialIsUsable(credential, scope.apiOrigin)
      ? credential : undefined;
  }
  function currentObservation(target: SelectedUploadTarget) {
    const selected = ports.readSelected();
    return selected.status === "success" && sameUploadTarget(selected.target, target) ? selected : undefined;
  }
  async function execute(preparing: UploadDescriptionAttempt, credential: AdmittedSigningCredential): Promise<void> {
    const request = signedRequests.begin("upload-description");
    let attempt = preparing;
    const body = JSON.stringify({ description: attempt.description });
    const secrets = jsonRequestRenderSecrets(credential.credentialId, [attempt.target.uploadRef, attempt.description], body);
    try {
      let signed: Rfc9421SignedRequest<"PATCH", string>;
      try {
        signed = await ports.preparer.json({ credential, method: "PATCH", body,
          url: buildUploadReadUrl(ports.readApiClient(), attempt.target.uploadRef), expectedApiOrigin: attempt.target.scope.apiOrigin });
      } catch {
        if (controller.owns(attempt)) {
          controller.interrupt();
          ports.reportOutcome(`Upload ${attempt.target.uploadRef}: Could not prepare the description update. No request was sent.`, "error");
        }
        return;
      }
      if (!controller.owns(attempt) || !signedRequests.isCurrent(request)) return;
      if (credentialFor(attempt.target) !== credential || ports.blocked(attempt.target) || currentObservation(attempt.target) === undefined) {
        controller.interrupt(); return;
      }
      const snapshot = developerRequestSnapshot({ owner: "upload-description", method: "PATCH", url: signed.url, headers: signed.headers, secrets });
      ports.armTabLocalRecovery();
      if (!signedRequests.publishHandoff(snapshot, request)) { controller.interrupt(); return; }
      const running = controller.handoff(attempt);
      if (running === undefined) return;
      attempt = running;
      let result: UploadDescriptionUpdateResult;
      try {
        result = await ports.runUploadDescriptionUpdate({ signedRequest: signed,
          upload: attempt.base, expectedApiOrigin: attempt.target.scope.apiOrigin, signal: request.lease.signal });
      } catch {
        result = { status: "unconfirmed", message: "The Upload description update is unconfirmed. The API may have changed it." };
      }
      if (!controller.owns(attempt) || !signedRequests.isCurrent(request)) return;
      if (result.status !== "success") result = { ...result, message: redactText(result.message, secrets) };
      controller.settle(attempt, result);
      if (result.status === "success") ports.acceptMetadata(attempt.target, result.response);
      try {
        signedRequests.publishSettlement({ ...snapshot, ...developerSnapshotFromSignedJsonMutation(result, secrets) }, request);
      } finally {
        if (result.status === "success") {
          try { ports.refreshUploads(attempt.target.scope); }
          catch {
            ports.reportOutcome(`Upload ${attempt.target.uploadRef}: Description saved, but the Uploads list could not refresh.`, "error");
            return;
          }
          ports.reportOutcome(`Upload ${attempt.target.uploadRef}: Description saved.`, "success");
        } else ports.reportOutcome(uploadOutcomeMessage(attempt.target.uploadRef, result.message), "error");
      }
    } finally { signedRequests.release(request); }
  }
  return {
    selectionChanged: (target: SelectedUploadTarget) => {
      const attempt = controller.read();
      if (attempt.status === "preparing" && !sameUploadTarget(attempt.target, target)) {
        signedRequests.cancel("upload-description");
        controller.interrupt();
      }
    },
    discard: (candidate: UploadDescriptionAttempt) => {
      if (!controller.owns(candidate) || uploadDescriptionIsActive(candidate)) return;
      if (candidate.status === "unconfirmed") ports.requireRefresh(candidate.target);
      controller.discard(candidate);
    },
    save: (target: SelectedUploadTarget, description: string) => {
      const credential = credentialFor(target);
      const selected = currentObservation(target);
      if (credential === undefined || ports.blocked(target) || selected === undefined) return;
      const current = controller.read();
      if (uploadDescriptionIsActive(current) || current.status === "unconfirmed") return;
      const issue = uploadDescriptionIssue(description);
      if (issue !== undefined) {
        ports.reportOutcome(uploadOutcomeMessage(target.uploadRef, issue), "error");
        return;
      }
      const attempt = controller.begin(target, selected.upload, description);
      if (attempt !== undefined) void execute(attempt, credential);
    },
    interrupt: (candidate: UploadDescriptionAttempt) => {
      if (!controller.owns(candidate)) return;
      signedRequests.cancel("upload-description"); controller.interrupt();
      const result = controller.read();
      if (candidate.status === "running" && result.status === "unconfirmed") {
        ports.reportOutcome(uploadOutcomeMessage(candidate.target.uploadRef, result.message), "error");
      }
    }
  };
}
