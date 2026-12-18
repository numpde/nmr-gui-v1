import { acceptResourcePage, createResourcePageRevalidation, executeResourcePageRevalidation } from "../resource-revalidation";
import type { ApiClient } from "../../../api/client";
import {
  buildJobAnalysisResultListUrl,
  JOB_ANALYSIS_RESULT_LIST_MAX_ITEMS,
  type JobAnalysisResultListResult,
  type SignedJobAnalysisResultListRequest
} from "../../../api/job-analysis-result-list";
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
  type AnalysisResultListReadTarget
} from "../analysis-result-state";
import {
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
type AnalysisResultListRequestRun = SignedRequestRun<"result-list">;

export type AnalysisResultListCoordinator = Readonly<{
  refresh: () => Promise<void>;
  continue: () => Promise<void>;
}>;

export type AnalysisResultListCoordinatorPorts = Readonly<{
  controller: Pick<
    AnalysisResultController,
    | "read"
    | "beginListRead"
    | "ownsListRead"
    | "completeListRead"
  >;
  listRequests: Readonly<{
    begin: () => AnalysisResultListRequestRun;
    executeRead: (
      options: SignedReadOptions<"result-list", JobAnalysisResultListResult>
    ) => Promise<void>;
  }>;
  signedRequestPreparer: Readonly<{
    sign: (
      input: SignedBodylessInput
    ) => Promise<Rfc9421SignedRequest<"GET", undefined>>;
  }>;
  runJobAnalysisResultList: AnalysisResultListRunner;
  readCredential: () => AdmittedSigningCredential | null;
  readCurrentJobScope: () => JobRequestScope | undefined;
  readApiClient: () => ApiClient;
  credentialIsUsable: (
    credential: AdmittedSigningCredential | null,
    apiOrigin: string
  ) => boolean;
}>;

export function createAnalysisResultListCoordinator(
  ports: AnalysisResultListCoordinatorPorts
): AnalysisResultListCoordinator {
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
        const page = acceptResourcePage(pageRead, incoming, "results", continueWith,
          response => response.jobRef === scope.jobRef);
        if (!page) return developerSnapshotFromResult(incoming, evidenceSecrets);
        const { result, revalidation } = page;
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
        return developerSnapshotFromReadUpdate(
          incoming,
          update.rejection ?? revalidation.rejection ?? null,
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

  return Object.freeze({ refresh, continue: continueList });
}
