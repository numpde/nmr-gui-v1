/** Runs bodyless signed usage reads through the shared request lifetime and diagnostic boundary. */
import { buildProjectUsageUrl, type runProjectUsage } from "../../../api/project-usage";
import type { ApiClient } from "../../../api/client";
import type { AdmittedSigningCredential } from "../credential-session-controller";
import type { ProjectUsageController } from "../project-usage-controller";
import type { ProjectRequestScope } from "../project-request-scope";
import type { SignedRequestPreparer } from "../signed-request-preparation";
import type { SignedRequestRuntime } from "../signed-request-runtime";
import { bodylessRequestRenderSecrets } from "../developer-request-secrets";
import { developerSnapshotFromResult } from "../developer-request-evidence";
import { discoveryFailureFromResult } from "../discovery-failure";

export function createProjectUsageReadCoordinator(ports: Readonly<{
  controller: ProjectUsageController; signedRequests: SignedRequestRuntime; preparer: SignedRequestPreparer;
  runProjectUsage: typeof runProjectUsage; readScope: () => ProjectRequestScope | undefined;
  readCredential: () => AdmittedSigningCredential | null; readApiClient: () => ApiClient;
  credentialIsUsable: (credential: AdmittedSigningCredential | null, apiOrigin: string) => boolean;
}>) {
  return { refresh(): void {
    const scope = ports.readScope();
    const credential = ports.readCredential();
    if (scope === undefined || credential === null || !ports.credentialIsUsable(credential, scope.apiOrigin)) return;
    const attempt = ports.controller.begin(scope);
    if (attempt === undefined) return;
    const request = ports.signedRequests.begin("project-usage");
    const secrets = bodylessRequestRenderSecrets(credential.credentialId, [scope.projectRef]);
    void ports.signedRequests.executeRead({ request, renderSecrets: secrets,
      ownsRequest: () => ports.controller.owns(attempt, ports.readScope()),
      prepare: () => ports.preparer.get({ credential, expectedApiOrigin: scope.apiOrigin,
        url: buildProjectUsageUrl(ports.readApiClient(), scope.projectRef) }),
      invoke: (signedRequest, signal) => ports.runProjectUsage({ signedRequest, signal,
        expectedApiOrigin: scope.apiOrigin, projectRef: scope.projectRef }),
      accept: result => {
        ports.controller.complete(attempt, ports.readScope(), result.status === "success" ? result : discoveryFailureFromResult(result, secrets));
        return developerSnapshotFromResult(result, secrets);
      },
      fail: () => ports.controller.complete(attempt, ports.readScope(), {
        status: "invalid", message: "Project usage could not be loaded. Try refreshing usage again."
      })
    });
  } };
}
