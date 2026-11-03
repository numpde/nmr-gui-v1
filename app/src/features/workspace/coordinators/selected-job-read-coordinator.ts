import type { ApiClient } from "../../../api/client";
import type { AutomaticEffectChain } from "../automatic-effect-chain";
import { RequestInputError } from "../../../api/request-input-error";
import type {
  JobReadResult,
  SignedJobReadRequest
} from "../../../api/job-read";
import type { Rfc9421SignedRequest } from "../../../auth/rfc9421-signing";
import type { AdmittedSigningCredential } from "../credential-session-controller";
import {
  developerSnapshotFromReadUpdate,
  developerSnapshotFromResult
} from "../developer-request-evidence";
import { bodylessRequestRenderSecrets } from "../developer-request-secrets";
import type {
  JobDirectoryController,
  JobDirectoryDetailSettlement
} from "../job-directory-controller";
import type { ProjectRequestScope } from "../project-request-scope";
import type {
  SelectedJob,
  SelectedJobDetailReadAttempt
} from "../selected-job-state";
import { sameProjectRequestScope } from "../project-request-scope";
import type { SignedBodylessInput } from "../signed-request-preparation";
import {
  redactedReadFailureMessage
} from "../signed-read-failure-message";
import type {
  SignedReadOptions,
  SignedRequestRun
} from "../signed-request-runtime";
import { buildJobReadUrl } from "../../../api/job-read";
import {
  jobRequestScope,
  type JobRequestScope,
  type JobSelectionTarget
} from "../job-request-scope";

type JobReadRunner = (
  request: SignedJobReadRequest
) => Promise<JobReadResult>;

type SelectedJobReadRequestRun = SignedRequestRun<"job-read">;

export type SelectedJobReadCoordinator = Readonly<{
  readExact: (candidate: SelectedJob, chain?: AutomaticEffectChain) => Promise<void>;
  refreshTarget: (target: JobSelectionTarget) => Promise<void>;
}>;

export type SelectedJobReadCoordinatorPorts = Readonly<{
  controller: Pick<
    JobDirectoryController,
    | "beginDetailRead"
    | "beginDetailRefresh"
    | "ownsDetailRead"
    | "recordDetailSuccess"
    | "recordDetailFailure"
  >;
  signedRequests: Readonly<{
    begin: () => SelectedJobReadRequestRun;
    executeRead: (
      options: SignedReadOptions<"job-read", JobReadResult>
    ) => Promise<void>;
  }>;
  signedRequestPreparer: Readonly<{
    sign: (
      input: SignedBodylessInput
    ) => Promise<Rfc9421SignedRequest<"GET", undefined>>;
  }>;
  runJobRead: JobReadRunner;
  readCredential: () => AdmittedSigningCredential | null;
  readCurrentProjectScope: () => ProjectRequestScope | undefined;
  readApiClient: () => ApiClient;
  credentialIsUsable: (
    credential: AdmittedSigningCredential | null,
    apiOrigin: string
  ) => boolean;
  applyJobSelectionChange: (
    selection: JobDirectoryDetailSettlement["selection"], chain?: AutomaticEffectChain
  ) => void;
  observeJobSnapshot: (
    scope: JobRequestScope,
    snapshot: import("../../../api/job-snapshot").JobSnapshot
  ) => void;
}>;

export function createSelectedJobReadCoordinator(
  ports: SelectedJobReadCoordinatorPorts
): SelectedJobReadCoordinator {
  const {
    controller,
    signedRequests,
    signedRequestPreparer,
    runJobRead,
    readCredential,
    readCurrentProjectScope,
    readApiClient,
    credentialIsUsable,
    applyJobSelectionChange
  } = ports;

  function readExact(candidate: SelectedJob, chain?: AutomaticEffectChain): Promise<void> {
    const authority = currentReadAuthority(candidate.target);
    if (authority === undefined) return Promise.resolve();
    const attempt = controller.beginDetailRead(candidate);
    if (attempt === undefined) return Promise.resolve();
    return executeRead(attempt, authority, chain);
  }

  function refreshTarget(target: JobSelectionTarget): Promise<void> {
    const authority = currentReadAuthority(target);
    if (authority === undefined) return Promise.resolve();
    const attempt = controller.beginDetailRefresh(target);
    if (attempt === undefined) return Promise.resolve();
    return executeRead(attempt, authority);
  }

  function currentReadAuthority(target: JobSelectionTarget) {
    const credential = readCredential();
    const scope = readCurrentProjectScope();
    const apiClient = readApiClient();
    if (
      credential === null ||
      scope === undefined ||
      !credentialIsUsable(credential, target.scope.apiOrigin) ||
      apiClient.origin !== target.scope.apiOrigin ||
      !sameProjectRequestScope(scope, target.scope)
    ) return undefined;
    return { credential, apiClient };
  }

  function executeRead(
    attempt: SelectedJobDetailReadAttempt,
    authority: NonNullable<ReturnType<typeof currentReadAuthority>>,
    chain?: AutomaticEffectChain
  ): Promise<void> {
    const { credential, apiClient } = authority;
    const request = signedRequests.begin();
    const renderSecrets = bodylessRequestRenderSecrets(
      credential.credentialId,
      [attempt.target.selection]
    );
    return signedRequests.executeRead({
      request,
      renderSecrets,
      ownsRequest: () => controller.ownsDetailRead(attempt),
      prepare: () => signedRequestPreparer.sign({
        credential,
        url: buildJobReadUrl(apiClient, {
          jobRef: attempt.target.selection
        }),
        expectedApiOrigin: attempt.target.scope.apiOrigin
      }),
      invoke: (signedRequest, signal) => runJobRead({
        signedRequest,
        expectedApiOrigin: attempt.target.scope.apiOrigin,
        signal
      }),
      accept: (result, evidenceSecrets) => {
        if (result.status !== "success") {
          const settled = controller.recordDetailFailure(
            attempt,
            redactedReadFailureMessage(result, evidenceSecrets)
          );
          if (settled === undefined) {
            throw new Error("Job-detail failure lost its active read attempt.");
          }
          return developerSnapshotFromResult(result, evidenceSecrets);
        }
        const settlement = controller.recordDetailSuccess(
          attempt,
          result.response
        );
        if (settlement === undefined) {
          throw new Error("Job-detail success lost its active read attempt.");
        }
        if (settlement.rejection === null) {
          ports.observeJobSnapshot(
            jobRequestScope(
              attempt.target.scope,
              attempt.target.selection
            ),
            result.response.job
          );
        }
        applyJobSelectionChange(settlement.selection, chain);
        return settlement.rejection !== null
          ? developerSnapshotFromReadUpdate(
              result,
              settlement.rejection,
              evidenceSecrets
            )
          : developerSnapshotFromResult(result, evidenceSecrets);
      },
      fail: (phase, error) => {
        const settled = controller.recordDetailFailure(
          attempt,
          phase === "preparation"
            ? safePreparationFailure(error)
            : "Job details could not be loaded."
        );
        if (settled === undefined) {
          throw new Error("Job-detail failure lost its active read attempt.");
        }
      }
    });
  }

  return Object.freeze({ readExact, refreshTarget });
}

function safePreparationFailure(error: unknown): string {
  return error instanceof RequestInputError
    ? error.message
    : "Job details could not be signed.";
}
