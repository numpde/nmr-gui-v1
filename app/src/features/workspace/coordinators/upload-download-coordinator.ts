/** Keeps download permission and streaming tied to the original Project while the user browses. */
import type { ApiClient } from "../../../api/client";
import { buildUploadDownloadUrl, type runUploadDownloadAccess } from "../../../api/upload-download";
import type { runUploadByteDownload, UploadByteDownloadResult } from "../../../api/upload-byte-download";
import type { UploadDownloadFileChoice } from "../upload-download-file-choice";
import type { AdmittedSigningCredential } from "../credential-session-controller";
import { sameProjectRequestScope, type ProjectRequestScope } from "../project-request-scope";
import { sameUploadTarget, type SelectedUploadState, type SelectedUploadTarget } from "../selected-upload-state";
import type { UploadDownloadController } from "../upload-download-controller";
import type { UploadDownloadAttempt } from "../upload-download-state";
import type { SignedRequestPreparer } from "../signed-request-preparation";
import type { SignedRequestRuntime } from "../signed-request-runtime";
import { developerRequestSnapshot, developerSnapshotFromSignedJsonMutation } from "../developer-request-evidence";
import { bodylessRequestRenderSecrets } from "../developer-request-secrets";
import { safeSignedActionError } from "../signed-action-error";
import { redactText } from "../../../diagnostics/redaction";

export function createUploadDownloadCoordinator(ports: Readonly<{
  reportOutcome: (message: string, tone: "success" | "error") => void;
  controller: UploadDownloadController; signedRequests: SignedRequestRuntime; preparer: SignedRequestPreparer;
  runUploadDownloadAccess: typeof runUploadDownloadAccess; runUploadByteDownload: typeof runUploadByteDownload;
  chooseFile: (name: string) => Promise<UploadDownloadFileChoice>;
  readScope: () => ProjectRequestScope | undefined; readSelected: () => SelectedUploadState;
  readCredential: () => AdmittedSigningCredential | null;
  credentialIsUsable: (credential: AdmittedSigningCredential, origin: string) => boolean;
  readApiClient: () => ApiClient; blocked: (target: SelectedUploadTarget) => boolean;
}>) {
  const { controller, signedRequests } = ports;
  function settle(attempt: UploadDownloadAttempt, result: UploadByteDownloadResult): void {
    if (!controller.owns(attempt)) return;
    controller.settle(attempt, result);
    if (result.status === "saved" || result.status === "failed") {
      ports.reportOutcome(`Upload ${attempt.target.uploadRef}: ${result.message}`,
        result.status === "saved" ? "success" : "error");
    }
  }

  async function execute(attempt: UploadDownloadAttempt, credential: AdmittedSigningCredential,
    destination: Promise<UploadDownloadFileChoice>) {
    const request = signedRequests.begin("upload-download");
    const { target, upload } = attempt;
    const secrets = bodylessRequestRenderSecrets(credential.credentialId, [target.uploadRef]);
    const owns = () => {
      const scope = ports.readScope();
      return controller.owns(attempt) && signedRequests.isCurrent(request) && scope !== undefined &&
        sameProjectRequestScope(scope, target.scope);
    };
    let failure = "Could not prepare the download. Choose Download file to try again.";
    try {
      let file: UploadDownloadFileChoice;
      try { file = await destination; }
      catch (error) {
        if (owns()) settle(attempt, { status: "failed", message: safeSignedActionError(error, "Could not open the file save picker.") });
        return;
      }
      if (!owns()) return;
      if (file.status === "cancelled") { settle(attempt, { status: "cancelled", message: "No download was started." }); return; }
      if (file.status === "unavailable") { settle(attempt, { status: "failed", message: file.message }); return; }
      controller.advance(attempt, "authorizing");
      const signed = await ports.preparer.post({ credential, expectedApiOrigin: target.scope.apiOrigin,
        url: buildUploadDownloadUrl(ports.readApiClient(), target.uploadRef) });
      if (!owns()) return;
      if (ports.readCredential() !== credential || !ports.credentialIsUsable(credential, target.scope.apiOrigin) || ports.blocked(target)) {
        settle(attempt, { status: "cancelled", message: "Download access was not requested because the current context changed." }); return;
      }
      const snapshot = developerRequestSnapshot({ owner: "upload-download", method: "POST", url: signed.url, headers: signed.headers, secrets });
      if (!signedRequests.publishHandoff(snapshot, request)) { controller.interrupt(); return; }
      failure = "Download access was not confirmed. Try Download file again to request fresh access.";
      const access = await ports.runUploadDownloadAccess({ signedRequest: signed, upload,
        expectedApiOrigin: target.scope.apiOrigin, signal: request.lease.signal });
      if (!owns()) return;
      signedRequests.publishSettlement({ ...snapshot, ...developerSnapshotFromSignedJsonMutation(access, secrets) }, request);
      if (access.status !== "success") {
        settle(attempt, { status: "failed", message: `${redactText(access.message, secrets)} Try Download file again to request fresh access.` }); return;
      }
      controller.advance(attempt, "downloading");
      failure = "File save completion could not be confirmed. Check the chosen file before using it, then try again.";
      const result = await ports.runUploadByteDownload({ grant: access.response, destination: file.destination,
        signal: request.lease.signal, progress: received => { if (owns()) controller.advance(attempt, "downloading", received); } });
      // Local file completion remains ours even after the signing context has changed.
      settle(attempt, result);
    } catch {
      settle(attempt, { status: "failed", message: failure });
    } finally { signedRequests.release(request); }
  }
  return {
    start: (target: SelectedUploadTarget) => {
      const selected = ports.readSelected();
      const scope = ports.readScope();
      const credential = ports.readCredential();
      if (selected.status !== "success" || !sameUploadTarget(selected.target, target) || selected.upload.finalizedAt === null ||
        scope === undefined || !sameProjectRequestScope(scope, target.scope) || credential === null ||
        !ports.credentialIsUsable(credential, scope.apiOrigin) || ports.blocked(target)) return;
      const attempt = controller.begin(target, selected.upload);
      if (attempt === undefined) return;
      // Call the browser picker in the original user-activation stack, before signing or network work.
      let destination: Promise<UploadDownloadFileChoice>;
      try { destination = ports.chooseFile(`upload-${target.uploadRef.slice("upload:sha256:".length)}.bin`); }
      catch (error) {
        settle(attempt, { status: "failed", message: safeSignedActionError(error, "Could not open the file save picker.") }); return;
      }
      void execute(attempt, credential, destination);
    },
    cancel: () => { controller.interrupt(); signedRequests.cancel("upload-download"); },
    dismiss: controller.dismiss
  };
}
