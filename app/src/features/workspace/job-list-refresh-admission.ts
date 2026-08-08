/**
 * Owns the pre-effect policy shared by Job-list commands and their panel
 * projection. It decides whether the current Project, list, and description
 * state permit a refresh; it does not allocate requests or settle state.
 */
import type { JobDescriptionUpdateState } from "./job-description-update-state";
import type { JobListState } from "./job-list-state";
import type { ProjectRequestScope } from "./project-request-scope";

export type JobListRefreshBlockReason =
  | "project-required"
  | "list-running"
  | "description-mutating";

/** A frozen decision that either permits a refresh for one exact scope or names its blocker. */
export type JobListRefreshAdmission =
  | Readonly<{
      status: "ready";
      scope: ProjectRequestScope;
    }>
  | Readonly<{
      status: "blocked";
      reason: JobListRefreshBlockReason;
    }>;

/**
 * Applies the refresh gates in product order: Project, running list, then
 * description mutation. A ready result retains the supplied scope by identity.
 */
export function jobListRefreshAdmission(
  jobList: JobListState,
  descriptionUpdate: JobDescriptionUpdateState,
  scope: ProjectRequestScope | undefined
): JobListRefreshAdmission {
  if (scope === undefined) {
    return Object.freeze({ status: "blocked", reason: "project-required" });
  }
  if (jobList.status === "running") {
    return Object.freeze({ status: "blocked", reason: "list-running" });
  }
  if (
    descriptionUpdate.status === "preparing" ||
    descriptionUpdate.status === "running"
  ) {
    return Object.freeze({ status: "blocked", reason: "description-mutating" });
  }
  return Object.freeze({ status: "ready", scope });
}
