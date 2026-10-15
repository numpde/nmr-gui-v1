import { createResourcePageRevalidation, executeResourcePageRevalidation, type ResourceRevalidation } from "../resource-revalidation";
import type { ReadRejection } from "../read-update";
/**
 * Runs signed Project-directory reads without owning Project selection
 * transitions. The Project controller owns exact attempt admission and
 * settlement; composition applies the resulting selection change.
 */

import type { ApiClient } from "../../../api/client";
import {
  buildProjectListUrl,
  PROJECT_LIST_MAX_ITEMS,
  type ProjectListResult,
  type SignedProjectListRequest
} from "../../../api/project-list";
import type { Rfc9421SignedRequest } from "../../../auth/rfc9421-signing";
import type { AdmittedSigningCredential } from "../credential-session-controller";
import type { CredentialRequestScope } from "../credential-request-scope";
import { developerSnapshotFromReadUpdate, developerSnapshotFromResult } from "../developer-request-evidence";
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
    revalidation: ResourceRevalidation<(typeof attempt.running.cursorHistory)[number]> = {}
  ): ProjectDirectoryReadSettlement {
    const settlement = ports.controller.completeRead(attempt, result, {
      // Mutation state may change while the request is in flight, so automatic
      // Project selection must use current authority rather than admission-time state.
      allowAutomaticSelectionChange: ports.projectSelectionChangeAllowed(),
      ...revalidation
    });
    if (settlement === undefined) {
      throw new Error(
        "Project-list settlement lost its active read attempt."
      );
    }

    // Applying the selection can execute a context transition. Keep that
    // consequence ahead of the request runtime's developer-evidence settlement.
    ports.applyProjectSelection(settlement.selection);
    return settlement;
  }

  /**
   * Admit and start one ordinary Project-list read. Missing signing authority
   * or rejected semantic admission produces no request.
   */
  function startProjectListRead(
    scope: CredentialRequestScope,
    target: ProjectReadTarget
  ): void {
    const credential = ports.readCredential();
    const apiClient = ports.readApiClient();
    if (
      credential === null ||
      apiClient.origin !== scope.apiOrigin ||
      !ports.credentialIsUsable(credential, scope.apiOrigin)
    ) return;

    const attempt = ports.controller.beginRead(scope, target);
    if (attempt === undefined) return;
    const initialCursor = attempt.running.loadingCursor;
    const pageRead = attempt.kind === "refresh" && attempt.running.projects.length > 0
      ? createResourcePageRevalidation<(typeof attempt.running.projects)[number], (typeof attempt.running.cursorHistory)[number]>(
          attempt.running.cursorHistory.length + 1, item => item.projectRef, attempt.running.projects.length) : undefined;
    void executeResourcePageRevalidation(initialCursor, () => ports.controller.ownsRead(attempt), (cursor, continueWith) => {
      const request = ports.requests.begin();
      const renderSecrets = bodylessRequestRenderSecrets(
        credential.credentialId,
        paginationRenderSecrets([], cursor)
      );

      return ports.requests.executeRead({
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
        accept: (incoming, evidenceSecrets) => {
          let result = incoming;
          let revalidation: ResourceRevalidation<(typeof attempt.running.cursorHistory)[number]> = {};
          let pageRejection: ReadRejection | null = null;
          if (incoming.status === "success" && pageRead !== undefined) {
            const decision = pageRead.accept({ items: incoming.response.projects, nextCursor: incoming.response.nextCursor });
            if (decision.kind === "continue") {
              continueWith(decision.cursor);
              return developerSnapshotFromResult(incoming, evidenceSecrets);
            }
            if (decision.kind === "rejected") {
              pageRejection = decision.rejection;
              revalidation = { rejection: decision.rejection };
              result = { status: "malformed-success", httpStatus: incoming.httpStatus, problem: { status: incoming.httpStatus, title: decision.rejection.message } };
            } else {
              result = { ...incoming, response: { ...incoming.response, projects: decision.page.items, nextCursor: decision.page.nextCursor } };
              revalidation = { cursorHistory: decision.page.cursorHistory };
            }
          }
          const settlement = settleProjectRead(
            attempt,
            result.status === "success"
              ? result
              : discoveryFailureFromResult(result, evidenceSecrets),
            revalidation
          );
          return developerSnapshotFromReadUpdate(
            incoming,
            settlement.rejection ?? pageRejection,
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
            }
          );
        }
      });
    });
  }

  function refresh(): void {
    const scope = ports.readCurrentCredentialScope();
    if (scope !== undefined) {
      startProjectListRead(scope, refreshTarget(scope));
    }
  }

  function continueList(): void {
    const target = projectPageTarget(ports.readProjectDiscovery());
    if (target === undefined) return;
    const scope = ports.readCurrentCredentialScope();
    if (scope !== undefined) startProjectListRead(scope, target);
  }

  return Object.freeze({ refresh, continue: continueList });
}
