import type { ApiClient } from "../../../api/client";
import { JOB_ANALYSIS_RESULT_LIST_MAX_ITEMS } from "../../../api/contract";
import {
  buildJobAnalysisResultListUrl,
  type JobAnalysisResultListResult,
  type SignedJobAnalysisResultListRequest
} from "../../../api/job-analysis-result-list";
import {
  buildJobAnalysisResultReadUrl,
  type ExpectedAnalysisResultRead,
  type JobAnalysisResultReadResult,
  type SignedJobAnalysisResultReadRequest
} from "../../../api/job-analysis-result-read";
import type { AnalysisResultRef } from "../../../api/analysis-result-ref";
import type { Rfc9421SignedRequest } from "../../../auth/rfc9421-signing";
import type { AdmittedSigningCredential } from "../credential-session-controller";
import { developerSnapshotFromReadUpdate } from "../developer-request-evidence";
import {
  bodylessRequestRenderSecrets,
  paginationRenderSecrets
} from "../developer-request-secrets";
import type {
  AnalysisResultController
} from "../analysis-result-controller";
import {
  analysisResultPageTarget,
  analysisResultReadRequestScope,
  analysisResultReadRetryTarget,
  type AnalysisResultListReadTarget
} from "../analysis-result-state";
import {
  sameJobRequestScope,
  type JobRequestScope
} from "../job-request-scope";
import type { SignedBodylessInput } from "../signed-request-preparation";
import { safeSignedActionError } from "../signed-action-error";
import { redactedReadFailureMessage } from "../signed-read-failure-message";
import type {
  SignedReadOptions,
  SignedRequestRun
} from "../signed-request-runtime";

type AnalysisResultListRunner = (
  request: SignedJobAnalysisResultListRequest
) => Promise<JobAnalysisResultListResult>;
type AnalysisResultReadRunner = (
  request: SignedJobAnalysisResultReadRequest,
  expected: ExpectedAnalysisResultRead
) => Promise<JobAnalysisResultReadResult>;

type AnalysisResultListRequestRun = SignedRequestRun<"result-list">;
type AnalysisResultDetailRequestRun = SignedRequestRun<"result-read">;

export type AnalysisResultReadCoordinator = Readonly<{
  list: Readonly<{
    refresh: () => void;
    continue: () => void;
    refreshForScope: (scope: JobRequestScope) => void;
  }>;
  result: Readonly<{
    open: (analysisResultRef: AnalysisResultRef) => void;
    retry: () => void;
  }>;
}>;

export type AnalysisResultReadCoordinatorPorts = Readonly<{
  controller: Pick<
    AnalysisResultController,
    | "read"
    | "beginListRead"
    | "ownsListRead"
    | "completeListRead"
    | "beginResultReadRef"
    | "ownsResultRead"
    | "completeResultRead"
  >;
  listRequests: Readonly<{
    begin: () => AnalysisResultListRequestRun;
    executeRead: (
      options: SignedReadOptions<"result-list", JobAnalysisResultListResult>
    ) => Promise<void>;
  }>;
  resultRequests: Readonly<{
    cancelCurrent: () => void;
    begin: () => AnalysisResultDetailRequestRun;
    executeRead: (
      options: SignedReadOptions<"result-read", JobAnalysisResultReadResult>
    ) => Promise<void>;
  }>;
  signedRequestPreparer: Readonly<{
    sign: (
      input: SignedBodylessInput
    ) => Promise<Rfc9421SignedRequest<"GET", undefined>>;
  }>;
  runJobAnalysisResultList: AnalysisResultListRunner;
  runJobAnalysisResultRead: AnalysisResultReadRunner;
  readCredential: () => AdmittedSigningCredential | null;
  readCurrentJobScope: () => JobRequestScope | undefined;
  readApiClient: () => ApiClient;
  credentialIsUsable: (
    credential: AdmittedSigningCredential | null,
    apiOrigin: string
  ) => boolean;
}>;

export function createAnalysisResultReadCoordinator(
  ports: AnalysisResultReadCoordinatorPorts
): AnalysisResultReadCoordinator {
  function startList(target: AnalysisResultListReadTarget): void {
    const credential = ports.readCredential();
    const scope = ports.readCurrentJobScope();
    const apiClient = ports.readApiClient();
    if (
      credential === null ||
      scope === undefined ||
      apiClient.origin !== scope.apiOrigin ||
      !ports.credentialIsUsable(credential, apiClient.origin)
    ) return;

    const started = ports.controller.beginListRead(scope, target);
    if (started === undefined) return;
    const request = ports.listRequests.begin();
    const cursor = started.attempt.running.loadingCursor;
    const renderSecrets = bodylessRequestRenderSecrets(
      credential.credentialId,
      paginationRenderSecrets([scope.jobRef], cursor)
    );
    if (started.resultReadInvalidated) {
      ports.resultRequests.cancelCurrent();
    }
    void ports.listRequests.executeRead({
      request,
      renderSecrets,
      ownsRequest: () => ports.controller.ownsListRead(started.attempt),
      prepare: () => ports.signedRequestPreparer.sign({
        credential,
        url: buildJobAnalysisResultListUrl(apiClient, {
          jobRef: scope.jobRef,
          limit: JOB_ANALYSIS_RESULT_LIST_MAX_ITEMS,
          ...(cursor === undefined ? {} : { cursor })
        }),
        expectedApiOrigin: scope.apiOrigin
      }),
      invoke: (signedRequest, signal) => ports.runJobAnalysisResultList({
        signedRequest,
        expectedApiOrigin: scope.apiOrigin,
        signal
      }),
      accept: (result, evidenceSecrets) => {
        const update = ports.controller.completeListRead(
          started.attempt,
          result.status === "success"
            ? result
            : {
                status: "error",
                message: redactedReadFailureMessage(result, evidenceSecrets)
              }
        );
        if (update === undefined) {
          throw new Error("AnalysisResult-list success lost its active read attempt.");
        }
        if (update.resultReadInvalidated) ports.resultRequests.cancelCurrent();
        return developerSnapshotFromReadUpdate(
          result,
          update.rejection,
          evidenceSecrets
        );
      },
      fail: (phase, error) => {
        const update = ports.controller.completeListRead(started.attempt, {
          status: "error",
          message: phase === "preparation"
            ? safeSignedActionError(error, "Results could not be requested.")
            : "Results could not be requested."
        });
        if (update === undefined) {
          throw new Error("AnalysisResult-list failure lost its active read attempt.");
        }
      }
    });
  }

  function refresh(): void {
    const scope = ports.readCurrentJobScope();
    if (scope !== undefined) startList(refreshTarget(scope));
  }

  function refreshForScope(scope: JobRequestScope): void {
    const currentScope = ports.readCurrentJobScope();
    const credential = ports.readCredential();
    const apiClient = ports.readApiClient();
    if (
      currentScope === undefined ||
      !sameJobRequestScope(currentScope, scope) ||
      credential === null ||
      apiClient.origin !== scope.apiOrigin ||
      !ports.credentialIsUsable(credential, apiClient.origin)
    ) return;
    startList(refreshTarget(scope));
  }

  function continueList(): void {
    const target = analysisResultPageTarget(ports.controller.read().list);
    if (target !== undefined) startList(target);
  }

  function open(analysisResultRef: AnalysisResultRef): void {
    const scope = ports.readCurrentJobScope();
    const credential = ports.readCredential();
    const apiClient = ports.readApiClient();
    if (
      scope === undefined ||
      credential === null ||
      apiClient.origin !== scope.apiOrigin ||
      !ports.credentialIsUsable(credential, apiClient.origin)
    ) return;
    const attempt = ports.controller.beginResultReadRef(scope, analysisResultRef);
    if (attempt === undefined) return;
    const attemptScope = analysisResultReadRequestScope(attempt.running);
    if (attemptScope === undefined) {
      throw new Error("AnalysisResult read attempt lost its request scope.");
    }
    const request = ports.resultRequests.begin();
    const expected: ExpectedAnalysisResultRead = {
      jobRef: attemptScope.jobRef,
      analysisResultRef: attempt.item.analysisResultRef,
      executionAttemptRef: attempt.item.executionAttemptRef,
      resultSchemaId: attempt.item.resultSchemaId,
      resultFingerprint: attempt.item.resultFingerprint,
      resultByteLength: attempt.item.resultByteLength,
      createdAt: attempt.item.createdAt
    };
    const renderSecrets = bodylessRequestRenderSecrets(
      credential.credentialId,
      [
        attemptScope.jobRef,
        attempt.item.analysisResultRef,
        attempt.item.executionAttemptRef,
        attempt.item.resultFingerprint
      ]
    );
    void ports.resultRequests.executeRead({
      request,
      renderSecrets,
      ownsRequest: () => ports.controller.ownsResultRead(attempt),
      prepare: () => ports.signedRequestPreparer.sign({
        credential,
        url: buildJobAnalysisResultReadUrl(apiClient, {
          jobRef: attemptScope.jobRef,
          analysisResultRef: attempt.item.analysisResultRef
        }),
        expectedApiOrigin: attemptScope.apiOrigin
      }),
      invoke: (signedRequest, signal) => ports.runJobAnalysisResultRead(
        { signedRequest, expectedApiOrigin: attemptScope.apiOrigin, signal },
        expected
      ),
      accept: (result, evidenceSecrets) => {
        const update = ports.controller.completeResultRead(
          attempt,
          result.status === "success"
            ? result
            : {
                status: "error",
                message: redactedReadFailureMessage(result, evidenceSecrets)
              }
        );
        if (update === undefined) {
          throw new Error("AnalysisResult read lost its active read attempt.");
        }
        return developerSnapshotFromReadUpdate(
          result,
          update.rejection,
          evidenceSecrets
        );
      },
      fail: (phase, error) => {
        const update = ports.controller.completeResultRead(attempt, {
          status: "error",
          message: phase === "preparation"
            ? safeSignedActionError(error, "Selected result could not be read.")
            : "Selected result could not be read."
        });
        if (update === undefined) {
          throw new Error("AnalysisResult read failure lost its active read attempt.");
        }
      }
    });
  }

  function retry(): void {
    const current = ports.controller.read();
    const target = analysisResultReadRetryTarget(current.list, current.read);
    if (target !== undefined) open(target.item.analysisResultRef);
  }

  const coordinator = {
    list: { refresh, continue: continueList, refreshForScope },
    result: { open, retry }
  } as const;
  return Object.freeze({
    list: Object.freeze(coordinator.list),
    result: Object.freeze(coordinator.result)
  });
}

function refreshTarget(scope: JobRequestScope): AnalysisResultListReadTarget {
  return { kind: "refresh", scope };
}
