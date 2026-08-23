/**
 * Owns the pre-effect policy shared by Job-list reads and their presentation.
 * It does not allocate requests or settle state.
 */
import type { JobDescriptionUpdateState } from "./job-description-update-state";
import type { JobListState } from "./job-list-state";
import type { ProjectRequestScope } from "./project-request-scope";

export type JobListReadBlockReason =
  | "project-required"
  | "list-running"
  | "description-mutating";

/** A decision that either permits a read for one exact scope or names its blocker. */
export type JobListReadAdmission =
  | Readonly<{
      status: "ready";
      scope: ProjectRequestScope;
    }>
  | Readonly<{
      status: "blocked";
      reason: JobListReadBlockReason;
    }>;

/** Apply the gates shared by Job-list refresh and continuation. */
export function jobListReadAdmission(
  jobList: Readonly<JobListState>,
  descriptionUpdate: Readonly<JobDescriptionUpdateState>,
  scope: ProjectRequestScope | undefined
): JobListReadAdmission {
  if (scope === undefined) {
    return { status: "blocked", reason: "project-required" };
  }
  if (jobList.status === "running") {
    return { status: "blocked", reason: "list-running" };
  }
  if (
    descriptionUpdate.status === "preparing" ||
    descriptionUpdate.status === "running"
  ) {
    return { status: "blocked", reason: "description-mutating" };
  }
  return { status: "ready", scope };
}
