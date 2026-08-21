import type { ApiClient } from "../../../api/client";
import { JOB_EXECUTION_ATTEMPT_LIST_MAX_ITEMS } from "../../../api/contract";
import {
  buildJobExecutionAttemptListUrl,
  type JobExecutionAttemptListResult,
  type SignedJobExecutionAttemptListRequest
} from "../../../api/job-execution-attempt-list";
import type { Rfc9421SignedRequest } from "../../../auth/rfc9421-signing";
import type { AdmittedSigningCredential } from "../credential-session-controller";
import { developerSnapshotFromReadUpdate } from "../developer-request-evidence";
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
import { refreshTarget } from "../page-target";

type ExecutionAttemptListRunner = (
  request: SignedJobExecutionAttemptListRequest
) => Promise<JobExecutionAttemptListResult>;
type ExecutionAttemptListRequestRun =
  SignedRequestRun<"execution-attempt-list">;

export type ExecutionAttemptReadCoordinator = Readonly<{
  refresh: () => Promise<void>;
  continue: () => void;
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

    const attempt = ports.controller.beginRead(scope, target);
    if (attempt === undefined) return Promise.resolve();
    const request = ports.requests.begin();
    const cursor = attempt.running.loadingCursor;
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
      accept: (result, secrets) => {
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
              }
        );
        if (update === undefined) {
          throw new Error(
            "Execution-attempt success lost its active read attempt."
          );
        }
        return developerSnapshotFromReadUpdate(
          result,
          update.rejection,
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
  }

  function refresh(): Promise<void> {
    const scope = ports.readCurrentJobScope();
    return scope === undefined
      ? Promise.resolve()
      : readTarget(refreshTarget(scope));
  }

  function continueList(): void {
    const current = ports.controller.read();
    const target = executionAttemptPageTarget(current);
    if (target !== undefined) {
      void readTarget(target);
      return;
    }
    if (current.status === "error" && current.retryCursor !== undefined) {
      refresh();
    }
  }

  return Object.freeze({ refresh, continue: continueList });
}
