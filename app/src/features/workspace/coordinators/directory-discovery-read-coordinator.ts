import { acceptResourcePage, createResourcePageRevalidation, executeResourcePageRevalidation, type ResourceRevalidation } from "../resource-revalidation";
import type { AnalysisKindRef } from "../../../api/analysis-kind-ref";
import {
  buildAnalysisKindListUrl,
  ANALYSIS_KIND_LIST_MAX_ITEMS,
  type AnalysisKindListResult,
  type SignedAnalysisKindListRequest
} from "../../../api/analysis-kind-list";
import {
  buildAnalysisProviderListUrl,
  ANALYSIS_PROVIDER_LIST_MAX_ITEMS,
  type AnalysisProviderListResult,
  type SignedAnalysisProviderListRequest
} from "../../../api/analysis-provider-list";
import type { ApiClient } from "../../../api/client";
import type { Rfc9421SignedRequest } from "../../../auth/rfc9421-signing";
import type {
  AnalysisKindController,
  AnalysisKindReadAttempt,
  AnalysisKindReadSettlement
} from "../analysis-kind-controller";
import {
  analysisKindPageTarget,
  type AnalysisKindDiscoveryState,
  type AnalysisKindReadTarget
} from "../analysis-kind-discovery-state";
import type { AdmittedSigningCredential } from "../credential-session-controller";
import type {
  AnalysisProviderController
} from "../analysis-provider-controller";
import {
  analysisProviderPageTarget,
  type AnalysisProviderDiscoveryState,
  type AnalysisProviderReadTarget
} from "../analysis-provider-discovery-state";
import {
  admittedAnalysisProviderRequestScope,
  type AnalysisProviderRequestScope
} from "../analysis-provider-request-scope";
import { developerSnapshotFromReadUpdate, developerSnapshotFromResult } from "../developer-request-evidence";
import {
  bodylessRequestRenderSecrets,
  projectQueryRenderSecrets,
  paginationRenderSecrets
} from "../developer-request-secrets";
import {
  discoveryFailureFromResult,
  type DiscoveryAttemptFailure
} from "../discovery-failure";
import { refreshTarget } from "../page-target";
import { sameProjectRequestScope, type ProjectRequestScope } from "../project-request-scope";
import type { ProjectSelectionTarget } from "../project-discovery-state";
import { jobCreateSelectionAuthority, type JobCreateWorkflow } from "../job-create-workflow";
import type { SignedBodylessInput } from "../signed-request-preparation";
import type {
  SignedReadOptions,
  SignedRequestRun
} from "../signed-request-runtime";

type AnalysisKindListRunner = (
  request: SignedAnalysisKindListRequest
) => Promise<AnalysisKindListResult>;
type AnalysisProviderListRunner = (
  request: SignedAnalysisProviderListRequest
) => Promise<AnalysisProviderListResult>;
type AnalysisKindListRequestRun = SignedRequestRun<"analysis-kind-list">;
type AnalysisProviderListRequestRun =
  SignedRequestRun<"analysis-provider-list">;
type AnalysisKindReadCompletion =
  | Extract<AnalysisKindListResult, { status: "success" }>
  | DiscoveryAttemptFailure;

export type DirectoryDiscoveryReadCoordinator = Readonly<{
  analysisKinds: Readonly<{
    refresh: () => void;
    continue: () => void;
    refreshAfterProjectSelection: () => void;
  }>;
  analysisProviders: Readonly<{
    refresh: () => void;
    continue: () => void;
  }>;
}>;

export type DirectoryDiscoveryReadCoordinatorPorts = Readonly<{
  analysisKindController: Pick<
    AnalysisKindController,
    "beginRead" | "ownsRead" | "completeRead" | "selectionTarget"
  >;
  analysisProviderController: Pick<
    AnalysisProviderController,
    "beginRead" | "ownsRead" | "completeRead"
  >;
  analysisKindRequests: Readonly<{
    begin: () => AnalysisKindListRequestRun;
    executeRead: (
      options: SignedReadOptions<"analysis-kind-list", AnalysisKindListResult>
    ) => Promise<void>;
  }>;
  analysisProviderRequests: Readonly<{
    begin: () => AnalysisProviderListRequestRun;
    executeRead: (
      options: SignedReadOptions<
        "analysis-provider-list",
        AnalysisProviderListResult
      >
    ) => Promise<void>;
  }>;
  signedRequestPreparer: Readonly<{
    sign: (
      input: SignedBodylessInput
    ) => Promise<Rfc9421SignedRequest<"GET", undefined>>;
  }>;
  runAnalysisKindList: AnalysisKindListRunner;
  runAnalysisProviderList: AnalysisProviderListRunner;
  readAnalysisKindDiscovery: () => AnalysisKindDiscoveryState;
  readAnalysisProviderDiscovery: () => AnalysisProviderDiscoveryState;
  readCurrentProjectScope: () => ProjectRequestScope | undefined;
  readProjectSelection: () => ProjectSelectionTarget | undefined;
  readJobCreate: () => JobCreateWorkflow;
  readSelectedAnalysisKindRef: () => AnalysisKindRef | null;
  readCredential: () => AdmittedSigningCredential | null;
  readApiClient: () => ApiClient;
  credentialIsUsable: (
    credential: AdmittedSigningCredential | null,
    apiOrigin: string
  ) => boolean;
  analysisKindManualReadAllowed: () => boolean;
  analysisKindSelectionChangeAllowed: () => boolean;
  applyAnalysisKindSelection: (analysisKindRef: AnalysisKindRef | null) => void;
}>;

export function createDirectoryDiscoveryReadCoordinator(
  ports: DirectoryDiscoveryReadCoordinatorPorts
): DirectoryDiscoveryReadCoordinator {
  function settleAnalysisKindRead(
    attempt: AnalysisKindReadAttempt,
    result: AnalysisKindReadCompletion,
    projectSelection: ProjectSelectionTarget | undefined,
    revalidation: ResourceRevalidation<(typeof attempt.running.cursorHistory)[number]> = {}
  ): AnalysisKindReadSettlement {
    const selectionAuthority = jobCreateSelectionAuthority(ports.readJobCreate());
    const settlement = ports.analysisKindController.completeRead(
      attempt,
      result,
      {
        currentScope: ports.readCurrentProjectScope(),
        selectedAnalysisKindRef: ports.readSelectedAnalysisKindRef(),
        allowSelectionChange: ports.analysisKindSelectionChangeAllowed(),
        ...revalidation
      }
    );
    if (settlement === undefined) {
      throw new Error("Analysis-kind settlement lost its active read attempt.");
    }
    const recommendation = settlement.selectionRecommendation;
    const currentScope = ports.readCurrentProjectScope();
    if (recommendation !== null && currentScope !== undefined &&
      sameProjectRequestScope(currentScope, attempt.running) &&
      ports.readProjectSelection() === projectSelection && jobCreateSelectionAuthority(ports.readJobCreate()) === selectionAuthority &&
      ports.readAnalysisKindDiscovery() === settlement.discovery &&
      ports.analysisKindSelectionChangeAllowed() && ports.readSelectedAnalysisKindRef() === recommendation.previous) {
      ports.applyAnalysisKindSelection(
        recommendation.next
      );
    }
    return settlement;
  }

  function startAnalysisKindRead(
    scope: ProjectRequestScope,
    target: AnalysisKindReadTarget
  ): void {
    const projectSelection = ports.readProjectSelection();
    const credential = ports.readCredential();
    const apiClient = ports.readApiClient();
    if (
      credential === null ||
      apiClient.origin !== scope.apiOrigin ||
      !ports.credentialIsUsable(credential, scope.apiOrigin)
    ) return;

    const attempt = ports.analysisKindController.beginRead(scope, target);
    if (attempt === undefined) return;
    const initialCursor = attempt.running.loadingCursor;
    const pageRead = attempt.kind === "refresh" && attempt.running.analysisKinds.length > 0
      ? createResourcePageRevalidation<(typeof attempt.running.analysisKinds)[number], (typeof attempt.running.cursorHistory)[number]>(
          attempt.running.cursorHistory.length + 1, item => item.analysisKindRef, attempt.running.analysisKinds.length) : undefined;
    void executeResourcePageRevalidation(initialCursor,
      () => ports.analysisKindController.ownsRead(attempt, ports.readCurrentProjectScope()), (cursor, continueWith) => {
      const request = ports.analysisKindRequests.begin();
      const renderSecrets = bodylessRequestRenderSecrets(
        credential.credentialId,
        paginationRenderSecrets(
          projectQueryRenderSecrets(scope.projectRef),
          cursor
        )
      );

      return ports.analysisKindRequests.executeRead({
        request,
        renderSecrets,
        ownsRequest: () => ports.analysisKindController.ownsRead(
          attempt,
          ports.readCurrentProjectScope()
        ),
        prepare: () => ports.signedRequestPreparer.sign({
          credential,
          url: buildAnalysisKindListUrl(apiClient, {
            projectRef: scope.projectRef,
            limit: ANALYSIS_KIND_LIST_MAX_ITEMS,
            ...(cursor === undefined ? {} : { cursor })
          }),
          expectedApiOrigin: scope.apiOrigin
        }),
        invoke: (signedRequest, signal) => ports.runAnalysisKindList({
          signedRequest,
          expectedApiOrigin: scope.apiOrigin,
          signal
        }),
        sensitiveQueryNames: ["project_ref"],
        accept: (incoming, evidenceSecrets) => {
          const page = acceptResourcePage(pageRead, incoming, "analysisKinds", continueWith,
            response => response.projectRef === scope.projectRef);
          if (!page) return developerSnapshotFromResult(incoming, evidenceSecrets);
          const { result, revalidation } = page;
          const settlement = settleAnalysisKindRead(
            attempt,
            result.status === "success"
              ? result
              : discoveryFailureFromResult(result, evidenceSecrets),
            projectSelection,
            revalidation
          );
          return developerSnapshotFromReadUpdate(
            incoming,
            settlement.rejection ?? revalidation.rejection ?? null,
            evidenceSecrets
          );
        },
        fail: (phase) => {
          settleAnalysisKindRead(attempt, {
            status: "invalid",
            message: phase === "preparation"
              ? "Analysis kinds could not be signed."
              : "Analysis kinds could not be loaded."
          }, projectSelection);
        }
      });
    });
  }

  function refreshAnalysisKinds(): void {
    if (!ports.analysisKindManualReadAllowed()) return;
    const scope = ports.readCurrentProjectScope();
    if (scope !== undefined) {
      startAnalysisKindRead(scope, refreshTarget(scope));
    }
  }

  function continueAnalysisKinds(): void {
    if (!ports.analysisKindManualReadAllowed()) return;
    const target = analysisKindPageTarget(ports.readAnalysisKindDiscovery());
    if (target === undefined) return;
    const scope = ports.readCurrentProjectScope();
    if (scope !== undefined) startAnalysisKindRead(scope, target);
  }

  function refreshAnalysisKindsAfterProjectSelection(): void {
    const scope = ports.readCurrentProjectScope();
    if (scope !== undefined) {
      startAnalysisKindRead(scope, refreshTarget(scope));
    }
  }

  function admittedCurrentAnalysisProviderScope():
    AnalysisProviderRequestScope | undefined {
    const projectScope = ports.readCurrentProjectScope();
    if (projectScope === undefined) return undefined;
    const analysisKindRef = ports.readSelectedAnalysisKindRef();
    if (analysisKindRef === null) return undefined;
    const selection = ports.analysisKindController.selectionTarget(
      projectScope,
      analysisKindRef
    );
    return admittedAnalysisProviderRequestScope(projectScope, selection);
  }

  function startAnalysisProviderRead(
    scope: AnalysisProviderRequestScope,
    target: AnalysisProviderReadTarget
  ): void {
    const credential = ports.readCredential();
    const apiClient = ports.readApiClient();
    if (
      credential === null ||
      apiClient.origin !== scope.apiOrigin ||
      !ports.credentialIsUsable(credential, scope.apiOrigin)
    ) return;

    if (ports.readAnalysisProviderDiscovery().status === "running") return;
    const attempt = ports.analysisProviderController.beginRead(scope, target);
    if (attempt === undefined) return;
    const initialCursor = attempt.running.loadingCursor;
    const pageRead = attempt.kind === "refresh" && attempt.running.providers.length > 0
      ? createResourcePageRevalidation<(typeof attempt.running.providers)[number], (typeof attempt.running.cursorHistory)[number]>(
          attempt.running.cursorHistory.length + 1, item => item.providerRef, attempt.running.providers.length) : undefined;
    void executeResourcePageRevalidation(initialCursor,
      () => ports.analysisProviderController.ownsRead(attempt, admittedCurrentAnalysisProviderScope()), (cursor, continueWith) => {
      const request = ports.analysisProviderRequests.begin();
      const renderSecrets = bodylessRequestRenderSecrets(
        credential.credentialId,
        paginationRenderSecrets(
          [scope.projectRef, scope.analysisKindRef],
          cursor
        )
      );

      return ports.analysisProviderRequests.executeRead({
        request,
        renderSecrets,
        ownsRequest: () => ports.analysisProviderController.ownsRead(
          attempt,
          admittedCurrentAnalysisProviderScope()
        ),
        prepare: () => ports.signedRequestPreparer.sign({
          credential,
          url: buildAnalysisProviderListUrl(apiClient, {
            projectRef: scope.projectRef,
            analysisKindRef: scope.analysisKindRef,
            limit: ANALYSIS_PROVIDER_LIST_MAX_ITEMS,
            ...(cursor === undefined ? {} : { cursor })
          }),
          expectedApiOrigin: scope.apiOrigin
        }),
        invoke: (signedRequest, signal) => ports.runAnalysisProviderList({
          signedRequest,
          expectedApiOrigin: scope.apiOrigin,
          signal
        }),
        sensitiveQueryNames: ["project_ref", "analysis_kind_ref"],
        accept: (incoming, evidenceSecrets) => {
          const page = acceptResourcePage(pageRead, incoming, "providers", continueWith);
          if (!page) return developerSnapshotFromResult(incoming, evidenceSecrets);
          const { result, revalidation } = page;
          const update = ports.analysisProviderController.completeRead(
            attempt,
            admittedCurrentAnalysisProviderScope(),
            result.status === "success"
              ? result
              : discoveryFailureFromResult(result, evidenceSecrets),
            revalidation
          );
          if (update === undefined) {
            throw new Error(
              "Analysis-provider settlement lost its active read attempt."
            );
          }
          return developerSnapshotFromReadUpdate(
            incoming,
            update.rejection ?? revalidation.rejection ?? null,
            evidenceSecrets
          );
        },
        fail: (phase) => {
          const update = ports.analysisProviderController.completeRead(
            attempt,
            admittedCurrentAnalysisProviderScope(),
            {
              status: "invalid",
              message: phase === "preparation"
                ? "Analysis providers could not be signed."
                : "Analysis providers could not be loaded."
            }
          );
          if (update === undefined) {
            throw new Error(
              "Analysis-provider failure lost its active read attempt."
            );
          }
        }
      });
    });
  }

  function refreshAnalysisProviders(): void {
    const scope = admittedCurrentAnalysisProviderScope();
    if (scope !== undefined) {
      startAnalysisProviderRead(scope, refreshTarget(scope));
    }
  }

  function continueAnalysisProviders(): void {
    const target = analysisProviderPageTarget(
      ports.readAnalysisProviderDiscovery()
    );
    if (target === undefined) return;
    const scope = admittedCurrentAnalysisProviderScope();
    if (scope !== undefined) startAnalysisProviderRead(scope, target);
  }

  return Object.freeze({
    analysisKinds: Object.freeze({
      refresh: refreshAnalysisKinds,
      continue: continueAnalysisKinds,
      refreshAfterProjectSelection: refreshAnalysisKindsAfterProjectSelection
    }),
    analysisProviders: Object.freeze({
      refresh: refreshAnalysisProviders,
      continue: continueAnalysisProviders
    })
  });
}
