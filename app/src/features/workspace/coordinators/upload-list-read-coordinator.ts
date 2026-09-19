import type { UploadMetadata } from "../../../api/upload-metadata";
import type { SelectedUploadController } from "../selected-upload-controller";
import type { SelectedUploadTarget } from "../selected-upload-state";
import { sameProjectRequestScope } from "../project-request-scope";
/** Executes controller-admitted Project reads; a completed mutation replaces any older list request. */
import { buildUploadListUrl } from "../../../api/upload-list";
import type { ApiClient } from "../../../api/client";
import type { AdmittedSigningCredential } from "../credential-session-controller";
import type { ProjectRequestScope } from "../project-request-scope";
import type { UploadDirectoryController, UploadReadAttempt } from "../upload-directory-controller";
import type { SignedRequestPreparer } from "../signed-request-preparation";
import type { SignedRequestRuntime } from "../signed-request-runtime";
import type { SignedGetRequest } from "../../../api/signed-fetch-transport";
import type { UploadListResult } from "../../../api/upload-list";
import type { UploadReadTarget } from "../upload-directory-state";
import { bodylessRequestRenderSecrets, paginationRenderSecrets, projectQueryRenderSecrets } from "../developer-request-secrets";
import { developerSnapshotFromResult } from "../developer-request-evidence";
import { discoveryFailureFromResult } from "../discovery-failure";

/** Shares signed execution between ordinary admitted reads and mutation-triggered replacement reads. */
export function createUploadListReadCoordinator(ports: Readonly<{
  controller: UploadDirectoryController;
  selectedUploadController: SelectedUploadController;
  observeDescription: (target: SelectedUploadTarget, upload: UploadMetadata) => void;
  signedRequests: SignedRequestRuntime;
  preparer: SignedRequestPreparer;
  runUploadList: (request: SignedGetRequest) => Promise<UploadListResult>;
  credentialIsUsable: (credential: AdmittedSigningCredential, origin: string) => boolean;
  readScope: () => ProjectRequestScope | undefined;
  readCredential: () => AdmittedSigningCredential | null;
  readApiClient: () => ApiClient;
}>) {
  function read(target: UploadReadTarget): void {
    const scope = ports.readScope();
    const credential = ports.readCredential();
    if (scope === undefined || credential === null || !ports.credentialIsUsable(credential, scope.apiOrigin)) return;
    const attempt = ports.controller.beginRead(scope, target);
    if (attempt === undefined) return;
    executeAttempt(attempt, credential);
  }
  function executeAttempt(attempt: UploadReadAttempt, credential: AdmittedSigningCredential): void {
    const { scope } = attempt;
    const selected = ports.selectedUploadController.read();
    const request = ports.signedRequests.begin("upload-list");
    const renderSecrets = bodylessRequestRenderSecrets(credential.credentialId,
      paginationRenderSecrets(projectQueryRenderSecrets(scope.projectRef), attempt.cursor));
    void ports.signedRequests.executeRead({
      request, renderSecrets, sensitiveQueryNames: ["project_ref", "cursor"],
      ownsRequest: () => ports.controller.ownsRead(attempt, ports.readScope()),
      prepare: () => ports.preparer.get({ credential, expectedApiOrigin: scope.apiOrigin,
        url: buildUploadListUrl(ports.readApiClient(), scope.projectRef, attempt.cursor) }),
      invoke: (signedRequest, signal) => ports.runUploadList({ signedRequest, signal, expectedApiOrigin: scope.apiOrigin }),
      accept: (result) => {
        ports.controller.completeRead(attempt, ports.readScope(), result.status === "success"
          ? result : discoveryFailureFromResult(result, renderSecrets));
        if (result.status === "success" && ports.controller.read().status === "success" && selected.status === "success" &&
          ports.selectedUploadController.read() === selected && sameProjectRequestScope(selected.target.scope, scope)) {
          const upload = result.response.uploads.find(item => item.uploadRef === selected.target.uploadRef);
          if (upload !== undefined) {
            ports.selectedUploadController.acceptMetadata(selected.target, upload);
            ports.observeDescription(selected.target, upload);
          }
        }
        return developerSnapshotFromResult(result, renderSecrets);
      },
      fail: () => ports.controller.completeRead(attempt, ports.readScope(), {
        status: "invalid", message: "Could not load Uploads. Refresh Uploads to try again."
      })
    });
  }
  function refresh(): void {
    const scope = ports.readScope();
    if (scope !== undefined) read({ kind: "refresh", scope });
  }
  return {
    read, refresh,
    observeMetadata: (target: SelectedUploadTarget, upload: UploadMetadata) => {
      const attempt = ports.controller.observeMetadata(target.scope, upload);
      if (attempt === undefined) return;
      const credential = ports.readCredential();
      if (credential === null || !ports.credentialIsUsable(credential, target.scope.apiOrigin)) {
        ports.controller.completeRead(attempt, ports.readScope(), {
          status: "invalid", message: "Could not refresh Uploads with the current credential. Check the credential and refresh Uploads."
        });
        return;
      }
      executeAttempt(attempt, credential);
    },
    refreshAfterMutation: () => {
      const scope = ports.readScope();
      const credential = ports.readCredential();
      if (scope === undefined || credential === null || !ports.credentialIsUsable(credential, scope.apiOrigin)) return;
      executeAttempt(ports.controller.beginRefreshAfterMutation(scope), credential);
    }
  };
}
