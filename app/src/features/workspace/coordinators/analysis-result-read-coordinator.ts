import { createResourcePageRevalidation, executeResourcePageRevalidation, type ResourceRevalidation } from "../resource-revalidation";
import type { ReadRejection } from "../read-update";
import type { ApiClient } from "../../../api/client";
import {
  buildJobAnalysisResultListUrl,
  JOB_ANALYSIS_RESULT_LIST_MAX_ITEMS,
  type JobAnalysisResultListResult,
  type SignedJobAnalysisResultListRequest
} from "../../../api/job-analysis-result-list";
import {
  buildJobAnalysisResultReadUrl,
  type JobAnalysisResultReadResult,
  type SignedJobAnalysisResultReadRequest
} from "../../../api/job-analysis-result-read";
import type { AnalysisResultRef } from "../../../api/analysis-result-ref";
import type { Rfc9421SignedRequest } from "../../../auth/rfc9421-signing";
import type { AdmittedSigningCredential } from "../credential-session-controller";
import { developerSnapshotFromReadUpdate, developerSnapshotFromResult } from "../developer-request-evidence";
import {
  bodylessRequestRenderSecrets,
  paginationRenderSecrets
} from "../developer-request-secrets";
import type {
  AnalysisResultController
} from "../analysis-result-controller";
import {
  analysisResultPageTarget,
  analysisResultReadRetryTarget,
  type AnalysisResultListReadTarget
} from "../analysis-result-state";
import {
  jobRequestScope,
  type JobRequestScope
} from "../job-request-scope";
import { refreshTarget } from "../page-target";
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
  request: SignedJobAnalysisResultReadRequest
) => Promise<JobAnalysisResultReadResult>;

type AnalysisResultListRequestRun = SignedRequestRun<"result-list">;
type AnalysisResultDetailRequestRun = SignedRequestRun<"result-read">;

export type AnalysisResultReadCoordinator = Readonly<{
  list: Readonly<{
    refresh: () => Promise<void>;
    continue: () => Promise<void>;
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
  function startList(
    target: AnalysisResultListReadTarget
  ): Promise<void> {
    const credential = ports.readCredential();
    const scope = ports.readCurrentJobScope();
    const apiClient = ports.readApiClient();
    if (
      credential === null ||
      scope === undefined ||
      apiClient.origin !== scope.apiOrigin ||
      !ports.credentialIsUsable(credential, apiClient.origin)
    ) return Promise.resolve();

    const started = ports.controller.beginListRead(scope, target);
    if (started === undefined) return Promise.resolve();
    const initialCursor = started.attempt.running.loadingCursor;
    const pageRead = started.attempt.kind === "refresh" && started.attempt.running.results.length > 0
      ? createResourcePageRevalidation<(typeof started.attempt.running.results)[number], (typeof started.attempt.running.cursorHistory)[number]>(
          started.attempt.running.cursorHistory.length + 1, item => item.analysisResultRef, started.attempt.running.results.length) : undefined;
    return executeResourcePageRevalidation(initialCursor, () => ports.controller.ownsListRead(started.attempt), (cursor, continueWith) => {
    const request = ports.listRequests.begin();
    const renderSecrets = bodylessRequestRenderSecrets(
      credential.credentialId,
      paginationRenderSecrets([scope.jobRef], cursor)
    );
    return ports.listRequests.executeRead({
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
      accept: (incoming, evidenceSecrets) => {
        let result = incoming;
        let revalidation: ResourceRevalidation<(typeof started.attempt.running.cursorHistory)[number]> = {};
        let pageRejection: ReadRejection | null = null;
        if (incoming.status === "success" && incoming.response.jobRef === scope.jobRef && pageRead !== undefined) {
          const decision = pageRead.accept({ items: incoming.response.results, nextCursor: incoming.response.nextCursor });
          if (decision.kind === "continue") {
            continueWith(decision.cursor);
            return developerSnapshotFromResult(incoming, evidenceSecrets);
          }
          if (decision.kind === "rejected") {
            pageRejection = decision.rejection;
            revalidation = { rejection: decision.rejection };
            result = { status: "malformed-success", httpStatus: incoming.httpStatus, problem: { status: incoming.httpStatus, title: decision.rejection.message } };
          } else {
            result = { ...incoming, response: { ...incoming.response, results: decision.page.items, nextCursor: decision.page.nextCursor } };
            revalidation = { cursorHistory: decision.page.cursorHistory };
          }
        }
        const update = ports.controller.completeListRead(
          started.attempt,
          result.status === "success"
            ? result
            : {
                status: "error",
                message: redactedReadFailureMessage(result, evidenceSecrets)
              },
          revalidation
        );
        if (update === undefined) {
          throw new Error("AnalysisResult-list success lost its active read attempt.");
        }
        if (update.resultReadInvalidated) ports.resultRequests.cancelCurrent();
        return developerSnapshotFromReadUpdate(
          incoming,
          update.rejection ?? pageRejection,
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
    });
  }

  function refresh(): Promise<void> {
    const scope = ports.readCurrentJobScope();
    return scope === undefined
      ? Promise.resolve()
      : startList(refreshTarget(scope));
  }

  function continueList(): Promise<void> {
    const target = analysisResultPageTarget(ports.controller.read().list);
    return target === undefined ? Promise.resolve() : startList(target);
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
    const attemptScope = jobRequestScope(
      attempt.running,
      attempt.running.jobRef
    );
    const request = ports.resultRequests.begin();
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
        { signedRequest, expectedApiOrigin: attemptScope.apiOrigin, signal }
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
    list: { refresh, continue: continueList },
    result: { open, retry }
  } as const;
  return Object.freeze({
    list: Object.freeze(coordinator.list),
    result: Object.freeze(coordinator.result)
  });
}
