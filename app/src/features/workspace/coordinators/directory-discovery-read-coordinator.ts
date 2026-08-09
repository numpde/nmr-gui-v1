import type { AnalysisKindRef } from "../../../api/analysis-kind-ref";
import {
  buildAnalysisKindListUrl,
  type AnalysisKindListResult,
  type SignedAnalysisKindListRequest
} from "../../../api/analysis-kind-list";
import {
  buildAnalysisProviderListUrl,
  type AnalysisProviderListResult,
  type SignedAnalysisProviderListRequest
} from "../../../api/analysis-provider-list";
import type { ApiClient } from "../../../api/client";
import {
  ANALYSIS_KIND_LIST_MAX_ITEMS,
  ANALYSIS_PROVIDER_LIST_MAX_ITEMS
} from "../../../api/contract";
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
import { developerSnapshotFromReadUpdate } from "../developer-request-evidence";
import {
  bodylessRequestRenderSecrets,
  jobListRenderSecrets,
  paginationRenderSecrets
} from "../developer-request-secrets";
import {
  discoveryFailureFromResult,
  type DiscoveryAttemptFailure
} from "../discovery-failure";
import { refreshTarget } from "../page-target";
import {
  sameProjectRequestScope,
  type ProjectRequestScope
} from "../project-request-scope";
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
    refreshForScope: (scope: ProjectRequestScope) => void;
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
    result: AnalysisKindReadCompletion
  ): AnalysisKindReadSettlement {
    const settlement = ports.analysisKindController.completeRead(
      attempt,
      result,
      {
        currentScope: ports.readCurrentProjectScope(),
        selectedAnalysisKindRef: ports.readSelectedAnalysisKindRef(),
        allowSelectionChange: ports.analysisKindSelectionChangeAllowed()
      }
    );
    if (settlement === undefined) {
      throw new Error("Analysis-kind settlement lost its active read attempt.");
    }
    if (settlement.selectionRecommendation !== null) {
      ports.applyAnalysisKindSelection(
        settlement.selectionRecommendation.next
      );
    }
    return settlement;
  }

  function startAnalysisKindRead(
    scope: ProjectRequestScope,
    target: AnalysisKindReadTarget
  ): void {
    const credential = ports.readCredential();
    const apiClient = ports.readApiClient();
    if (
      credential === null ||
      apiClient.origin !== scope.apiOrigin ||
      !ports.credentialIsUsable(credential, scope.apiOrigin)
    ) return;

    const attempt = ports.analysisKindController.beginRead(scope, target);
    if (attempt === undefined) return;
    const request = ports.analysisKindRequests.begin();
    const cursor = attempt.running.loadingCursor;
    const renderSecrets = bodylessRequestRenderSecrets(
      credential.credentialId,
      paginationRenderSecrets(
        jobListRenderSecrets(scope.projectRef),
        cursor
      )
    );

    void ports.analysisKindRequests.executeRead({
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
      accept: (result, evidenceSecrets) => {
        const settlement = settleAnalysisKindRead(
          attempt,
          result.status === "success"
            ? result
            : discoveryFailureFromResult(result, evidenceSecrets)
        );
        return developerSnapshotFromReadUpdate(
          result,
          settlement.rejection,
          evidenceSecrets
        );
      },
      fail: (phase) => {
        settleAnalysisKindRead(attempt, {
          status: "invalid",
          message: phase === "preparation"
            ? "Analysis kinds could not be signed."
            : "Analysis kinds could not be loaded."
        });
      }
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

  function refreshAnalysisKindsForScope(scope: ProjectRequestScope): void {
    const currentScope = ports.readCurrentProjectScope();
    if (
      currentScope === undefined ||
      !sameProjectRequestScope(currentScope, scope)
    ) return;
    startAnalysisKindRead(currentScope, refreshTarget(scope));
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

    const attempt = ports.analysisProviderController.beginRead(scope, target);
    if (attempt === undefined) return;
    const request = ports.analysisProviderRequests.begin();
    const cursor = attempt.running.loadingCursor;
    const renderSecrets = bodylessRequestRenderSecrets(
      credential.credentialId,
      paginationRenderSecrets(
        [scope.projectRef, scope.analysisKindRef],
        cursor
      )
    );

    void ports.analysisProviderRequests.executeRead({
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
      accept: (result, evidenceSecrets) => {
        const update = ports.analysisProviderController.completeRead(
          attempt,
          admittedCurrentAnalysisProviderScope(),
          result.status === "success"
            ? result
            : discoveryFailureFromResult(result, evidenceSecrets)
        );
        if (update === undefined) {
          throw new Error(
            "Analysis-provider settlement lost its active read attempt."
          );
        }
        return developerSnapshotFromReadUpdate(
          result,
          update.rejection,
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
      refreshForScope: refreshAnalysisKindsForScope
    }),
    analysisProviders: Object.freeze({
      refresh: refreshAnalysisProviders,
      continue: continueAnalysisProviders
    })
  });
}
