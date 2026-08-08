import type { ApiClient } from "../../../api/client";
import { JOB_LIST_MAX_ITEMS } from "../../../api/contract";
import {
  buildJobListUrl,
  type JobListResult,
  type SignedJobListRequest
} from "../../../api/job-list";
import type { Rfc9421SignedRequest } from "../../../auth/rfc9421-signing";
import type { AdmittedSigningCredential } from "../credential-session-controller";
import { developerSnapshotFromReadUpdate } from "../developer-request-evidence";
import {
  bodylessRequestRenderSecrets,
  jobListRenderSecrets,
  paginationRenderSecrets
} from "../developer-request-secrets";
import type {
  JobDirectoryController,
  JobDirectoryListSettlement
} from "../job-directory-controller";
import type { JobDescriptionUpdateState } from "../job-description-update-workflow";
import {
  jobListPageTarget,
  type JobListReadTarget,
  type JobListState
} from "../job-list-state";
import {
  jobListRefreshAdmission,
  type JobListRefreshAdmission
} from "../job-list-refresh-admission";
import {
  sameProjectRequestScope,
  type ProjectRequestScope
} from "../project-request-scope";
import type { SignedBodylessInput } from "../signed-request-preparation";
import { safeSignedActionError } from "../signed-action-error";
import { discoveryFailureFromResult } from "../discovery-failure";
import type {
  SignedReadOptions,
  SignedRequestRun
} from "../signed-request-runtime";
import { refreshTarget } from "../page-target";

type JobListRunner = (
  request: SignedJobListRequest
) => Promise<JobListResult>;
type JobListRequestRun = SignedRequestRun<"job-list">;

/**
 * Owns Job-list transport and controller settlement. Cross-feature effects
 * remain in the supplied callback so selection and mutation observation stay
 * ordered by the workspace composition boundary.
 */
export type JobListReadCoordinator = Readonly<{
  refresh: () => void;
  continue: () => void;
  refreshForScope: (scope: ProjectRequestScope) => void;
}>;

export type JobListReadSettlement = Readonly<{
  scope: ProjectRequestScope;
  settlement: JobDirectoryListSettlement;
}>;

export type JobListReadCoordinatorPorts = Readonly<{
  controller: Pick<
    JobDirectoryController,
    "beginListRead" | "ownsListRead" | "completeListRead"
  >;
  requests: Readonly<{
    begin: () => JobListRequestRun;
    executeRead: (
      options: SignedReadOptions<"job-list", JobListResult>
    ) => Promise<void>;
  }>;
  signedRequestPreparer: Readonly<{
    sign: (
      input: SignedBodylessInput
    ) => Promise<Rfc9421SignedRequest<"GET", undefined>>;
  }>;
  runJobList: JobListRunner;
  readJobList: () => JobListState;
  readJobDescriptionUpdate: () => JobDescriptionUpdateState;
  readCurrentProjectScope: () => ProjectRequestScope | undefined;
  readCredential: () => AdmittedSigningCredential | null;
  readApiClient: () => ApiClient;
  credentialIsUsable: (
    credential: AdmittedSigningCredential | null,
    apiOrigin: string
  ) => boolean;
  applyJobListSettlement: (consequence: JobListReadSettlement) => void;
}>;

/** Build the Job-list commands from exact read, signing, and settlement ports. */
export function createJobListReadCoordinator(
  ports: JobListReadCoordinatorPorts
): JobListReadCoordinator {
  // The controller admits the semantic attempt before the request runtime can
  // allocate a lease; its admitted running state is the cursor authority.
  function startRead(target: JobListReadTarget, scope: ProjectRequestScope): void {
    const credential = ports.readCredential();
    const apiClient = ports.readApiClient();
    if (
      credential === null ||
      apiClient.origin !== scope.apiOrigin ||
      !ports.credentialIsUsable(credential, scope.apiOrigin)
    ) return;

    const attempt = ports.controller.beginListRead(scope, target);
    if (attempt === undefined) return;

    const request = ports.requests.begin();
    const cursor = attempt.running.loadingCursor;
    const evidenceSecrets = bodylessRequestRenderSecrets(
      credential.credentialId,
      paginationRenderSecrets(jobListRenderSecrets(scope.projectRef), cursor)
    );

    void ports.requests.executeRead({
      request,
      renderSecrets: evidenceSecrets,
      sensitiveQueryNames: ["project_ref"],
      ownsRequest: () => ports.controller.ownsListRead(attempt),
      prepare: () => ports.signedRequestPreparer.sign({
        credential,
        url: buildJobListUrl(apiClient, {
          projectRef: scope.projectRef,
          limit: JOB_LIST_MAX_ITEMS,
          ...(cursor === undefined ? {} : { cursor })
        }),
        expectedApiOrigin: scope.apiOrigin
      }),
      invoke: (signedRequest, signal) => ports.runJobList({
        signedRequest,
        expectedApiOrigin: scope.apiOrigin,
        signal
      }),
      accept: (result, secrets) => {
        const settlement = ports.controller.completeListRead(
          attempt,
          result.status === "success"
            ? result
            : discoveryFailureFromResult(result, secrets)
        );
        if (settlement === undefined) {
          throw new Error("Job-list settlement lost its active read attempt.");
        }
        ports.applyJobListSettlement(Object.freeze({ scope, settlement }));
        return developerSnapshotFromReadUpdate(
          result,
          settlement.rejection,
          secrets
        );
      },
      fail: (phase, error) => {
        const settlement = ports.controller.completeListRead(attempt, {
          status: "invalid",
          message: phase === "preparation"
            ? safeSignedActionError(error, "Job list could not be signed.")
            : "Job list could not be loaded."
        });
        if (settlement === undefined) {
          throw new Error("Job-list failure lost its active read attempt.");
        }
      }
    });
  }

  function refresh(): void {
    const scope = ports.readCurrentProjectScope();
    const admission = jobListRefreshAdmission(
      ports.readJobList(),
      ports.readJobDescriptionUpdate(),
      scope
    );
    if (admission.status === "ready") {
      startRead(refreshTarget(admission.scope), admission.scope);
    }
  }

  function continueList(): void {
    const currentList = ports.readJobList();
    const target = jobListPageTarget(currentList);
    if (target === undefined) return;
    const admission = jobListRefreshAdmission(
      currentList,
      ports.readJobDescriptionUpdate(),
      ports.readCurrentProjectScope()
    );
    if (admission.status === "ready") startRead(target, admission.scope);
  }

  function refreshForScope(scope: ProjectRequestScope): void {
    const currentScope = ports.readCurrentProjectScope();
    if (
      currentScope === undefined ||
      !sameProjectRequestScope(currentScope, scope)
    ) return;
    const admission = jobListRefreshAdmission(
      ports.readJobList(),
      ports.readJobDescriptionUpdate(),
      scope
    );
    if (admission.status === "ready") startRead(refreshTarget(scope), scope);
  }

  return Object.freeze({ refresh, continue: continueList, refreshForScope });
}
