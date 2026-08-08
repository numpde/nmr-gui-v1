/**
 * Runs signed Project-directory reads without owning Project selection
 * transitions. The Project controller owns exact attempt admission and
 * settlement; composition applies the resulting selection change.
 */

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
import {
  discoveryFailureFromResult,
  type DiscoveryAttemptFailure
} from "../discovery-failure";
import { refreshTarget } from "../page-target";
import type {
  ProjectDirectoryController,
  ProjectDirectoryReadAttempt,
  ProjectDirectoryReadSettlement,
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
type ProjectReadCompletion =
  | Extract<ProjectListResult, { status: "success" }>
  | DiscoveryAttemptFailure;

/** Synchronous commands for refreshing or continuing Project discovery. */
export type ProjectReadCoordinator = Readonly<{
  refresh: () => void;
  continue: () => void;
}>;

/** Exact capabilities for discovery with one composition-owned selection callback. */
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

/**
 * Creates inert commands that admit controller state before allocating a
 * signed request. Request execution starts asynchronously after admission.
 */
export function createProjectReadCoordinator(
  ports: ProjectReadCoordinatorPorts
): ProjectReadCoordinator {
  /** Settle one exact attempt before the request runtime can finalize evidence. */
  function settleProjectRead(
    attempt: ProjectDirectoryReadAttempt,
    result: ProjectReadCompletion,
    lostAttemptMessage: string
  ): ProjectDirectoryReadSettlement {
    const settlement = ports.controller.completeRead(attempt, result, {
      // Mutation state may change while the request is in flight, so automatic
      // Project selection must use current authority rather than admission-time state.
      allowAutomaticSelectionChange: ports.projectSelectionChangeAllowed()
    });
    if (settlement === undefined) throw new Error(lostAttemptMessage);

    // Applying the selection can execute a context transition. Keep that
    // consequence ahead of the request runtime's developer-evidence settlement.
    ports.applyProjectSelection(settlement.selection);
    return settlement;
  }

  /**
   * Admit and start one ordinary Project-list read. Missing signing authority
   * or rejected semantic admission produces no request.
   */
  function startProjectListRead(target: ProjectReadTarget): void {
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
        const settlement = settleProjectRead(
          attempt,
          result.status === "success"
            ? result
            : discoveryFailureFromResult(result, evidenceSecrets),
          "Project-list settlement lost its active read attempt."
        );
        return developerSnapshotFromReadUpdate(
          result,
          settlement.rejection,
          evidenceSecrets
        );
      },
      fail: (phase) => {
        settleProjectRead(
          attempt,
          {
            status: "invalid",
            message: phase === "preparation"
              ? "Project list could not be signed."
              : "Project list could not be loaded."
          },
          "Project-list failure lost its active read attempt."
        );
      }
    });
  }

  function refresh(): void {
    if (!ports.projectSelectionChangeAllowed()) return;
    const scope = ports.readCurrentCredentialScope();
    if (scope !== undefined) startProjectListRead(refreshTarget(scope));
  }

  function continueList(): void {
    if (!ports.projectSelectionChangeAllowed()) return;
    const target = projectPageTarget(ports.readProjectDiscovery());
    if (target !== undefined) startProjectListRead(target);
  }

  return Object.freeze({ refresh, continue: continueList });
}
