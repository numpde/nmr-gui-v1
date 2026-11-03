/** Reads the selected Project Upload without depending on its presence in a directory page. */
import { buildUploadReadUrl, type runUploadRead } from "../../../api/upload-read";
import type { ApiClient } from "../../../api/client";
import type { AdmittedSigningCredential } from "../credential-session-controller";
import { sameProjectRequestScope, type ProjectRequestScope } from "../project-request-scope";
import type { SelectedUploadController } from "../selected-upload-controller";
import type { SelectedUploadTarget } from "../selected-upload-state";
import type { SignedRequestPreparer } from "../signed-request-preparation";
import type { SignedRequestRuntime } from "../signed-request-runtime";
import { bodylessRequestRenderSecrets } from "../developer-request-secrets";
import { developerSnapshotFromResult } from "../developer-request-evidence";
import { discoveryFailureFromResult } from "../discovery-failure";
import { uploadOutcomeMessage } from "../operation-outcome-presentation";

export function createSelectedUploadReadCoordinator(ports: Readonly<{
  controller: SelectedUploadController; signedRequests: SignedRequestRuntime;
  preparer: SignedRequestPreparer; runUploadRead: typeof runUploadRead;
  readScope: () => ProjectRequestScope | undefined;
  readCredential: () => AdmittedSigningCredential | null;
  credentialIsUsable: (credential: AdmittedSigningCredential, origin: string) => boolean;
  readApiClient: () => ApiClient;
  reportIssue: (message: string) => void;
  selected: (target: SelectedUploadTarget) => void;
  blocked: (target: SelectedUploadTarget) => boolean;
  reconcileDirectory: (target: SelectedUploadTarget, upload: import("../../../api/upload-metadata").UploadMetadata) => void;
  observed: (target: SelectedUploadTarget) => void;
}>) {
  function select(target: SelectedUploadTarget): void {
    if (ports.blocked(target)) return;
    const scope = ports.readScope();
    const credential = ports.readCredential();
    if (scope === undefined || !sameProjectRequestScope(scope, target.scope) || credential === null ||
      credential.principalRef !== scope.principalRef || !ports.credentialIsUsable(credential, scope.apiOrigin)) return;
    const attempt = ports.controller.begin(target);
    if (attempt === undefined || !ports.controller.owns(attempt, ports.readScope())) return;
    ports.selected(target);
    if (!ports.controller.owns(attempt, ports.readScope())) return;
    const request = ports.signedRequests.begin("upload-read");
    const renderSecrets = bodylessRequestRenderSecrets(credential.credentialId, [target.uploadRef]);
    const isCurrentSettlement = (settled: ReturnType<SelectedUploadController["read"]> | undefined) => {
      const currentScope = ports.readScope();
      return settled !== undefined && ports.controller.read() === settled && currentScope !== undefined && sameProjectRequestScope(scope, currentScope);
    };
    void ports.signedRequests.executeRead({ request, renderSecrets,
      ownsRequest: () => ports.controller.owns(attempt, ports.readScope()),
      prepare: () => ports.preparer.get({ credential, expectedApiOrigin: scope.apiOrigin,
        url: buildUploadReadUrl(ports.readApiClient(), target.uploadRef) }),
      invoke: (signedRequest, signal) => ports.runUploadRead({ signedRequest, signal,
        expectedApiOrigin: scope.apiOrigin, uploadRef: target.uploadRef, projectRef: scope.projectRef }),
      accept: (result) => {
        const settled = ports.controller.complete(attempt, ports.readScope(), result.status === "success"
          ? result : discoveryFailureFromResult(result, renderSecrets));
        if (settled?.status === "error" && isCurrentSettlement(settled)) ports.reportIssue(uploadOutcomeMessage(target.uploadRef, settled.message));
        if (settled?.status === "success" && result.status === "success") {
          if (isCurrentSettlement(settled)) ports.observed(target);
          if (isCurrentSettlement(settled)) ports.reconcileDirectory(target, result.response);
        }
        return developerSnapshotFromResult(result, renderSecrets);
      },
      fail: () => {
        const settled = ports.controller.complete(attempt, ports.readScope(), {
          status: "invalid", message: "Could not load Upload details. Refresh details to try again."
        });
        if (settled?.status === "error" && isCurrentSettlement(settled)) ports.reportIssue(uploadOutcomeMessage(target.uploadRef, settled.message));
      }
    });
  }
  return { select, refresh: (candidate: SelectedUploadTarget) => {
    const current = ports.controller.read();
    if (current.status !== "idle" && current.target === candidate) select(candidate);
  } };
}
