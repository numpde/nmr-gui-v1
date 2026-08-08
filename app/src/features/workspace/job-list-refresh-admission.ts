import type { JobDescriptionUpdateState } from "./job-description-update-state";
import type { JobListState } from "./job-list-state";
import type { ProjectRequestScope } from "./project-request-scope";

export type JobListRefreshBlockReason =
  | "project-required"
  | "list-running"
  | "description-mutating";

export type JobListRefreshAdmission =
  | Readonly<{
      status: "ready";
      scope: ProjectRequestScope;
    }>
  | Readonly<{
      status: "blocked";
      reason: JobListRefreshBlockReason;
    }>;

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
