/** Owns signed authorization until one native download handoff or cancellation. */
import type { ApiClient } from "../../../api/client";
import { buildUploadDownloadUrl, type runUploadDownloadAccess } from "../../../api/upload-download";
import type { UploadDownloadOpening, UploadDownloadTarget } from "../upload-download-target";
import { uploadDownloadFailure, uploadDownloadAccessFailure } from "../upload-download-failure";
import type { AdmittedSigningCredential } from "../credential-session-controller";
import { sameProjectRequestScope, type ProjectRequestScope } from "../project-request-scope";
import { sameUploadTarget, type SelectedUploadState, type SelectedUploadTarget } from "../selected-upload-state";
import type { UploadDownloadController } from "../upload-download-controller";
import type { UploadDownloadAttempt, UploadDownloadOutcome } from "../upload-download-state";
import type { SignedRequestPreparer } from "../signed-request-preparation";
import type { SignedRequestRuntime } from "../signed-request-runtime";
import { developerRequestSnapshot, developerSnapshotFromSignedJsonMutation } from "../developer-request-evidence";
import { bodylessRequestRenderSecrets } from "../developer-request-secrets";
import { uploadOutcomeMessage } from "../operation-outcome-presentation";

export function createUploadDownloadCoordinator(ports: Readonly<{
  reportOutcome: (message: string, tone: "success" | "error") => void;
  controller: UploadDownloadController; signedRequests: SignedRequestRuntime; preparer: SignedRequestPreparer;
  runUploadDownloadAccess: typeof runUploadDownloadAccess;
  openDownload: () => UploadDownloadOpening;
  readScope: () => ProjectRequestScope | undefined; readSelected: () => SelectedUploadState;
  readCredential: () => AdmittedSigningCredential | null;
  credentialIsUsable: (credential: AdmittedSigningCredential, origin: string) => boolean;
  readApiClient: () => ApiClient; blocked: (target: SelectedUploadTarget) => boolean;
}>) {
  const { controller, signedRequests } = ports;
  function settle(attempt: UploadDownloadAttempt, result: UploadDownloadOutcome): void {
    if (!controller.owns(attempt)) return;
    controller.settle(attempt, result);
    if (result.status === "requested" || result.status === "failed") {
      ports.reportOutcome(uploadOutcomeMessage(attempt.target.uploadRef, result.status === "requested" ? "Download requested. Check your browser downloads for progress." : result.message),
        result.status === "requested" ? "success" : "error");
    }
  }

  async function execute(attempt: UploadDownloadAttempt, credential: AdmittedSigningCredential,
    download: UploadDownloadTarget) {
    const request = signedRequests.begin("upload-download");
    const { target, upload } = attempt;
    const secrets = bodylessRequestRenderSecrets(credential.credentialId, [target.uploadRef]);
    const owns = () => {
      const scope = ports.readScope();
      return controller.owns(attempt) && signedRequests.isCurrent(request) && scope !== undefined &&
        sameProjectRequestScope(scope, target.scope);
    };
    let handedOff = false;
    let stage: "prepare" | "authorize" | "handoff" = "prepare";
    const close = () => download.close();
    request.lease.signal.addEventListener("abort", close, { once: true });
    try {
      const signed = await ports.preparer.post({ credential, expectedApiOrigin: target.scope.apiOrigin,
        url: buildUploadDownloadUrl(ports.readApiClient(), target.uploadRef) });
      if (!owns()) return;
      if (ports.readCredential() !== credential || !ports.credentialIsUsable(credential, target.scope.apiOrigin) || ports.blocked(target)) {
        settle(attempt, { status: "cancelled" }); return;
      }
      const snapshot = developerRequestSnapshot({ owner: "upload-download", method: "POST", url: signed.url, headers: signed.headers, secrets });
      if (!signedRequests.publishHandoff(snapshot, request)) { controller.interrupt(); return; }
      stage = "authorize";
      const access = await ports.runUploadDownloadAccess({ signedRequest: signed, upload,
        expectedApiOrigin: target.scope.apiOrigin, signal: request.lease.signal });
      if (!owns()) return;
      signedRequests.publishSettlement({ ...snapshot, ...developerSnapshotFromSignedJsonMutation(access, secrets) }, request);
      if (access.status !== "success") {
        settle(attempt, uploadDownloadAccessFailure(access, secrets)); return;
      }
      if (ports.readCredential() !== credential || !ports.credentialIsUsable(credential, target.scope.apiOrigin) || ports.blocked(target)) {
        settle(attempt, { status: "cancelled" }); return;
      }
      stage = "handoff";
      handedOff = download.submit(access.response) === "submitted";
      settle(attempt, { status: handedOff ? "requested" : "cancelled" });
    } catch {
      if (owns()) settle(attempt, uploadDownloadFailure(stage));
    } finally {
      request.lease.signal.removeEventListener("abort", close);
      if (!handedOff) {
        close();
        if (controller.owns(attempt)) settle(attempt, { status: "cancelled" });
      }
      signedRequests.release(request);
    }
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
      // The tab must open before signing or network work consumes user activation.
      let opening: UploadDownloadOpening;
      try { opening = ports.openDownload(); }
      catch { settle(attempt, uploadDownloadFailure("open")); return; }
      if (opening.status === "blocked") { settle(attempt, uploadDownloadFailure("blocked")); return; }
      void execute(attempt, credential, opening.target);
    },
    cancel: () => { controller.interrupt(); signedRequests.cancel("upload-download"); }
  };
}
