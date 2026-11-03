import { createResourcePageRevalidation, executeResourcePageRevalidation, type ResourceRevalidation } from "../resource-revalidation";
import type { ReadRejection } from "../read-update";
import type { ApiClient } from "../../../api/client";
import { jobListEffect, type AutomaticEffectChain } from "../automatic-effect-chain";
import {
  buildJobListUrl,
  JOB_LIST_MAX_ITEMS,
  type JobListResult,
  type SignedJobListRequest
} from "../../../api/job-list";
import type { Rfc9421SignedRequest } from "../../../auth/rfc9421-signing";
import type { AdmittedSigningCredential } from "../credential-session-controller";
import { developerSnapshotFromReadUpdate, developerSnapshotFromResult } from "../developer-request-evidence";
import {
  bodylessRequestRenderSecrets,
  projectQueryRenderSecrets,
  paginationRenderSecrets
} from "../developer-request-secrets";
import type {
  JobDirectoryController,
  JobDirectoryListSettlement
} from "../job-directory-controller";
import type { JobDescriptionUpdateState } from "../job-description-update-state";
import {
  jobListPageTarget,
  type JobListReadTarget,
  type JobListState
} from "../job-list-state";
import { jobListReadAdmission } from "../job-list-read-admission";
import type { ProjectRequestScope } from "../project-request-scope";
import type { ProjectSelectionTarget } from "../project-discovery-state";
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
  refreshAutomatic: (chain: AutomaticEffectChain) => void;
  continue: () => void;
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
  readProjectSelection: () => ProjectSelectionTarget | undefined;
  readCredential: () => AdmittedSigningCredential | null;
  readApiClient: () => ApiClient;
  credentialIsUsable: (
    credential: AdmittedSigningCredential | null,
    apiOrigin: string
  ) => boolean;
  applyJobListSettlement: (consequence: JobListReadSettlement, chain?: AutomaticEffectChain) => void;
}>;

/** Build the Job-list commands from exact read, signing, and settlement ports. */
export function createJobListReadCoordinator(
  ports: JobListReadCoordinatorPorts
): JobListReadCoordinator {
  // The controller admits the semantic attempt before the request runtime can
  // allocate a lease; its admitted running state is the cursor authority.
  function startRead(target: JobListReadTarget, scope: ProjectRequestScope, chain?: AutomaticEffectChain): void {
    const selectionAtStart = ports.readProjectSelection();
    const credential = ports.readCredential();
    const apiClient = ports.readApiClient();
    if (
      credential === null ||
      apiClient.origin !== scope.apiOrigin ||
      !ports.credentialIsUsable(credential, scope.apiOrigin)
    ) return;

    const attempt = ports.controller.beginListRead(scope, target);
    if (attempt === undefined) return;

    const initialCursor = attempt.running.loadingCursor;
    const pageRead = attempt.kind === "refresh" && (attempt.running.response?.jobs.length ?? 0) > 0
      ? createResourcePageRevalidation<NonNullable<typeof attempt.running.response>["jobs"][number], (typeof attempt.running.cursorHistory)[number]>(
          attempt.running.cursorHistory.length + 1, item => item.jobRef, attempt.running.response?.jobs.length ?? 0) : undefined;
    void executeResourcePageRevalidation(initialCursor, () => ports.controller.ownsListRead(attempt), (cursor, continueWith) => {
      const request = ports.requests.begin();
      const evidenceSecrets = bodylessRequestRenderSecrets(
        credential.credentialId,
        paginationRenderSecrets(projectQueryRenderSecrets(scope.projectRef), cursor)
      );

      return ports.requests.executeRead({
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
        accept: (incoming, secrets) => {
          let result = incoming;
          let revalidation: ResourceRevalidation<(typeof attempt.running.cursorHistory)[number]> = {};
          let pageRejection: ReadRejection | null = null;
          if (incoming.status === "success" && incoming.response.projectRef === scope.projectRef && pageRead !== undefined) {
            const decision = pageRead.accept({ items: incoming.response.jobs, nextCursor: incoming.response.nextCursor });
            if (decision.kind === "continue") {
              continueWith(decision.cursor);
              return developerSnapshotFromResult(incoming, secrets);
            }
            if (decision.kind === "rejected") {
              pageRejection = decision.rejection;
              revalidation = { rejection: decision.rejection };
              result = { status: "malformed-success", httpStatus: incoming.httpStatus, problem: { status: incoming.httpStatus, title: decision.rejection.message } };
            } else {
              result = { ...incoming, response: { ...incoming.response, jobs: decision.page.items, nextCursor: decision.page.nextCursor } };
              revalidation = { cursorHistory: decision.page.cursorHistory };
            }
          }
          const settlement = ports.controller.completeListRead(
            attempt,
            result.status === "success"
              ? result
              : discoveryFailureFromResult(result, secrets),
            revalidation
          );
          if (settlement === undefined) {
            throw new Error("Job-list settlement lost its active read attempt.");
          }
          if (ports.readProjectSelection() === selectionAtStart) {
            ports.applyJobListSettlement(Object.freeze({ scope, settlement }), chain);
          }
          return developerSnapshotFromReadUpdate(
            incoming,
            settlement.rejection ?? pageRejection,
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
    });
  }

  function refresh(): void {
    const scope = ports.readCurrentProjectScope();
    const admission = jobListReadAdmission(
      ports.readJobList(),
      ports.readJobDescriptionUpdate(),
      scope
    );
    if (admission.status === "ready") {
      startRead(refreshTarget(admission.scope), admission.scope);
    }
  }

  function refreshAutomatic(chain: AutomaticEffectChain): void {
    const admission = jobListReadAdmission(ports.readJobList(), ports.readJobDescriptionUpdate(), ports.readCurrentProjectScope());
    if (admission.status !== "ready") return;
    chain.dispatch(jobListEffect(admission.scope.projectRef), child =>
      startRead(refreshTarget(admission.scope), admission.scope, child));
  }

  function continueList(): void {
    const currentList = ports.readJobList();
    const target = jobListPageTarget(currentList);
    if (target === undefined) return;
    const admission = jobListReadAdmission(
      currentList,
      ports.readJobDescriptionUpdate(),
      ports.readCurrentProjectScope()
    );
    if (admission.status === "ready") startRead(target, admission.scope);
  }

  return Object.freeze({ refresh, refreshAutomatic, continue: continueList });
}
