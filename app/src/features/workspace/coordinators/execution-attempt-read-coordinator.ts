import { createResourcePageRevalidation, executeResourcePageRevalidation, type ResourceRevalidation } from "../resource-revalidation";
import type { ReadRejection } from "../read-update";
import type { ApiClient } from "../../../api/client";
import {
  buildJobExecutionAttemptListUrl,
  JOB_EXECUTION_ATTEMPT_LIST_MAX_ITEMS,
  type JobExecutionAttemptListResult,
  type SignedJobExecutionAttemptListRequest
} from "../../../api/job-execution-attempt-list";
import type { Rfc9421SignedRequest } from "../../../auth/rfc9421-signing";
import type { AdmittedSigningCredential } from "../credential-session-controller";
import { developerSnapshotFromReadUpdate, developerSnapshotFromResult } from "../developer-request-evidence";
import {
  bodylessRequestRenderSecrets,
  paginationRenderSecrets
} from "../developer-request-secrets";
import type {
  ExecutionAttemptController
} from "../execution-attempt-controller";
import {
  executionAttemptPageTarget,
  type ExecutionAttemptListReadTarget
} from "../execution-attempt-list-state";
import type { JobRequestScope } from "../job-request-scope";
import { safeSignedActionError } from "../signed-action-error";
import type { SignedBodylessInput } from "../signed-request-preparation";
import {
  redactedReadFailureMessage
} from "../signed-read-failure-message";
import type {
  SignedReadOptions,
  SignedRequestRun
} from "../signed-request-runtime";
import type { JobUpdateEvent } from "../workspace-update-policy";
import type { JobSelectionTarget } from "../job-request-scope";
import { resourceDataArrived, resourceRecords } from "../resource-observation";
import { refreshTarget } from "../page-target";

type ExecutionAttemptListRunner = (
  request: SignedJobExecutionAttemptListRequest
) => Promise<JobExecutionAttemptListResult>;
type ExecutionAttemptListRequestRun =
  SignedRequestRun<"execution-attempt-list">;

export type ExecutionAttemptReadCoordinator = Readonly<{
  refresh: () => Promise<void>;
  continue: () => Promise<void>;
}>;

export type ExecutionAttemptReadCoordinatorPorts = Readonly<{
  controller: Pick<
    ExecutionAttemptController,
    "read" | "beginRead" | "ownsRead" | "completeRead"
  >;
  requests: Readonly<{
    begin: () => ExecutionAttemptListRequestRun;
    executeRead: (
      options: SignedReadOptions<
        "execution-attempt-list",
        JobExecutionAttemptListResult
      >
    ) => Promise<void>;
  }>;
  signedRequestPreparer: Readonly<{
    sign: (
      input: SignedBodylessInput
    ) => Promise<Rfc9421SignedRequest<"GET", undefined>>;
  }>;
  runJobExecutionAttemptList: ExecutionAttemptListRunner;
  readCredential: () => AdmittedSigningCredential | null;
  readCurrentJobScope: () => JobRequestScope | undefined;
  readSelectedJobTarget: () => JobSelectionTarget | undefined;
  onUpdateEvent: (event: JobUpdateEvent) => void;
  readApiClient: () => ApiClient;
  credentialIsUsable: (
    credential: AdmittedSigningCredential | null,
    apiOrigin: string
  ) => boolean;
}>;

export function createExecutionAttemptReadCoordinator(
  ports: ExecutionAttemptReadCoordinatorPorts
): ExecutionAttemptReadCoordinator {
  function readTarget(target: ExecutionAttemptListReadTarget): Promise<void> {
    const credential = ports.readCredential();
    const scope = ports.readCurrentJobScope();
    const apiClient = ports.readApiClient();
    if (
      credential === null ||
      scope === undefined ||
      apiClient.origin !== scope.apiOrigin ||
      !ports.credentialIsUsable(credential, scope.apiOrigin)
    ) return Promise.resolve();

    const selectedTarget = ports.readSelectedJobTarget();
    const attempt = ports.controller.beginRead(scope, target);
    if (attempt === undefined) return Promise.resolve();
    const initialCursor = attempt.running.loadingCursor;
    const pageRead = attempt.kind === "refresh" && attempt.running.attempts.length > 0
      ? createResourcePageRevalidation<(typeof attempt.running.attempts)[number], (typeof attempt.running.cursorHistory)[number]>(
          attempt.running.cursorHistory.length + 1, item => item.executionAttemptRef, attempt.running.attempts.length) : undefined;
    let changed = false;
    return executeResourcePageRevalidation(initialCursor, () => ports.controller.ownsRead(attempt), (cursor, continueWith) => {
    const request = ports.requests.begin();
    const evidenceSecrets = bodylessRequestRenderSecrets(
      credential.credentialId,
      paginationRenderSecrets([scope.jobRef], cursor)
    );
    return ports.requests.executeRead({
      request,
      renderSecrets: evidenceSecrets,
      ownsRequest: () => ports.controller.ownsRead(attempt),
      prepare: () => ports.signedRequestPreparer.sign({
        credential,
        url: buildJobExecutionAttemptListUrl(apiClient, {
          jobRef: scope.jobRef,
          includeDiagnostic: true,
          limit: JOB_EXECUTION_ATTEMPT_LIST_MAX_ITEMS,
          ...(cursor === undefined ? {} : { cursor })
        }),
        expectedApiOrigin: scope.apiOrigin
      }),
      invoke: (signedRequest, signal) => ports.runJobExecutionAttemptList({
        signedRequest,
        expectedApiOrigin: scope.apiOrigin,
        signal
      }),
      accept: (incoming, secrets) => {
        let result = incoming;
        let revalidation: ResourceRevalidation<(typeof attempt.running.cursorHistory)[number]> = {};
        let pageRejection: ReadRejection | null = null;
        if (incoming.status === "success" && pageRead !== undefined) {
          const decision = pageRead.accept({ items: incoming.response.attempts, nextCursor: incoming.response.nextCursor });
          if (decision.kind === "continue") {
            continueWith(decision.cursor);
            return developerSnapshotFromResult(incoming, secrets);
          }
          if (decision.kind === "rejected") {
            pageRejection = decision.rejection;
            revalidation = { rejection: decision.rejection };
            result = { status: "malformed-success", httpStatus: incoming.httpStatus, problem: { status: incoming.httpStatus, title: decision.rejection.message } };
          } else {
            result = { ...incoming, response: { ...incoming.response, attempts: decision.page.items, nextCursor: decision.page.nextCursor } };
            revalidation = { cursorHistory: decision.page.cursorHistory };
          }
        }
        const update = ports.controller.completeRead(
          attempt,
          result.status === "success"
            ? result
            : {
                status: "error",
                cause:
                  result.status === "malformed-success" ||
                  result.status === "response-too-large"
                    ? "malformed-response"
                    : "request-failure",
                message: redactedReadFailureMessage(result, secrets)
              },
          revalidation
        );
        if (update === undefined) {
          throw new Error(
            "Execution-attempt success lost its active read attempt."
          );
        }
        if (attempt.kind === "refresh" && update.state.status === "success" && update.rejection === null) {
          changed = resourceDataArrived(
            resourceRecords(attempt.running.attempts, item => item.executionAttemptRef, false),
            resourceRecords(update.state.attempts, item => item.executionAttemptRef, update.state.nextCursor === null)
          );
        }
        return developerSnapshotFromReadUpdate(
          incoming,
          update.rejection ?? pageRejection,
          secrets
        );
      },
      fail: (phase, error) => {
        const responseProcessingFailed = phase === "response-processing";
        const update = ports.controller.completeRead(attempt, {
          status: "error",
          cause: responseProcessingFailed
            ? "response-processing-failure"
            : "request-failure",
          message: phase === "preparation"
            ? safeSignedActionError(
                error,
                "Execution-attempt request could not be prepared."
              )
            : responseProcessingFailed
              ? "Execution-attempt response could not be processed."
              : "Execution-attempt request failed after handoff."
        });
        if (update === undefined) {
          throw new Error(
            "Execution-attempt failure lost its active read attempt."
          );
        }
      }
    });
    }).then(() => {
      if (changed && selectedTarget !== undefined) {
        ports.onUpdateEvent({ kind: "attempts-changed", target: selectedTarget });
      }
    });
  }

  function refresh(): Promise<void> {
    const scope = ports.readCurrentJobScope();
    return scope === undefined
      ? Promise.resolve()
      : readTarget(refreshTarget(scope));
  }

  function continueList(): Promise<void> {
    const target = executionAttemptPageTarget(ports.controller.read());
    return target === undefined ? Promise.resolve() : readTarget(target);
  }

  return Object.freeze({ refresh, continue: continueList });
}
