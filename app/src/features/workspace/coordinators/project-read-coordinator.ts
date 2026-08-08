import type { ApiClient } from "../../../api/client";
import { PROJECT_LIST_MAX_ITEMS } from "../../../api/contract";
import {
  buildProjectListUrl,
  type ProjectListResult,
  type SignedProjectListRequest
} from "../../../api/project-list";
import type { Rfc9421SignedRequest } from "../../../auth/rfc9421-signing";
import type { AdmittedSigningCredential } from "../credential-session-controller";
import type { CredentialRequestScope } from "../credential-request-scope";
import { developerSnapshotFromReadUpdate } from "../developer-request-evidence";
import {
  bodylessRequestRenderSecrets,
  paginationRenderSecrets
} from "../developer-request-secrets";
import { discoveryFailureFromResult } from "../discovery-failure";
import { refreshTarget } from "../page-target";
import type {
  ProjectDirectoryController,
  ProjectDirectorySelectionChange
} from "../project-directory-controller";
import {
  projectPageTarget,
  type ProjectDiscoveryState,
  type ProjectReadTarget
} from "../project-discovery-state";
import type { SignedBodylessInput } from "../signed-request-preparation";
import type {
  SignedReadOptions,
  SignedRequestRun
} from "../signed-request-runtime";

type ProjectListRunner = (
  request: SignedProjectListRequest
) => Promise<ProjectListResult>;
type ProjectListRequestRun = SignedRequestRun<"project-list">;

/** Owns Project discovery reads while leaving Project transitions in composition. */
export type ProjectReadCoordinator = Readonly<{
  refresh: () => void;
  continue: () => void;
}>;

export type ProjectReadCoordinatorPorts = Readonly<{
  controller: Pick<
    ProjectDirectoryController,
    "beginRead" | "ownsRead" | "completeRead"
  >;
  requests: Readonly<{
    begin: () => ProjectListRequestRun;
    executeRead: (
      options: SignedReadOptions<"project-list", ProjectListResult>
    ) => Promise<void>;
  }>;
  signedRequestPreparer: Readonly<{
    sign: (
      input: SignedBodylessInput
    ) => Promise<Rfc9421SignedRequest<"GET", undefined>>;
  }>;
  runProjectList: ProjectListRunner;
  readProjectDiscovery: () => ProjectDiscoveryState;
  readCurrentCredentialScope: () => CredentialRequestScope | undefined;
  readCredential: () => AdmittedSigningCredential | null;
  readApiClient: () => ApiClient;
  credentialIsUsable: (
    credential: AdmittedSigningCredential | null,
    apiOrigin: string
  ) => boolean;
  projectSelectionChangeAllowed: () => boolean;
  applyProjectSelection: (change: ProjectDirectorySelectionChange) => void;
}>;

export function createProjectReadCoordinator(
  ports: ProjectReadCoordinatorPorts
): ProjectReadCoordinator {
  function readTarget(target: ProjectReadTarget): void {
    const credential = ports.readCredential();
    const scope = ports.readCurrentCredentialScope();
    const apiClient = ports.readApiClient();
    if (
      credential === null ||
      scope === undefined ||
      apiClient.origin !== scope.apiOrigin ||
      !ports.credentialIsUsable(credential, scope.apiOrigin)
    ) return;

    const attempt = ports.controller.beginRead(scope, target);
    if (attempt === undefined) return;
    const request = ports.requests.begin();
    const cursor = attempt.running.loadingCursor;
    const renderSecrets = bodylessRequestRenderSecrets(
      credential.credentialId,
      paginationRenderSecrets([], cursor)
    );

    void ports.requests.executeRead({
      request,
      renderSecrets,
      ownsRequest: () => ports.controller.ownsRead(attempt),
      prepare: () => ports.signedRequestPreparer.sign({
        credential,
        url: buildProjectListUrl(apiClient, {
          limit: PROJECT_LIST_MAX_ITEMS,
          ...(cursor === undefined ? {} : { cursor })
        }),
        expectedApiOrigin: scope.apiOrigin
      }),
      invoke: (signedRequest, signal) => ports.runProjectList({
        signedRequest,
        expectedApiOrigin: scope.apiOrigin,
        signal
      }),
      accept: (result, evidenceSecrets) => {
        const settlement = ports.controller.completeRead(
          attempt,
          result.status === "success"
            ? result
            : discoveryFailureFromResult(result, evidenceSecrets),
          {
            allowAutomaticSelectionChange:
              ports.projectSelectionChangeAllowed()
          }
        );
        if (settlement === undefined) {
          throw new Error("Project-list settlement lost its active read attempt.");
        }
        ports.applyProjectSelection(settlement.selection);
        return developerSnapshotFromReadUpdate(
          result,
          settlement.rejection,
          evidenceSecrets
        );
      },
      fail: (phase) => {
        const settlement = ports.controller.completeRead(
          attempt,
          {
            status: "invalid",
            message: phase === "preparation"
              ? "Project list could not be signed."
              : "Project list could not be loaded."
          },
          {
            allowAutomaticSelectionChange:
              ports.projectSelectionChangeAllowed()
          }
        );
        if (settlement === undefined) {
          throw new Error("Project-list failure lost its active read attempt.");
        }
        ports.applyProjectSelection(settlement.selection);
      }
    });
  }

  function refresh(): void {
    if (!ports.projectSelectionChangeAllowed()) return;
    const scope = ports.readCurrentCredentialScope();
    if (scope !== undefined) readTarget(refreshTarget(scope));
  }

  function continueList(): void {
    if (!ports.projectSelectionChangeAllowed()) return;
    const target = projectPageTarget(ports.readProjectDiscovery());
    if (target !== undefined) readTarget(target);
  }

  return Object.freeze({ refresh, continue: continueList });
}
