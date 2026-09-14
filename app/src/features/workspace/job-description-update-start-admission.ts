import type { ImportedSigningCredential } from "../../auth/client-signing-credential";
import type { JobDescriptionUpdateResolvedCandidate } from "./job-description-update-controller";
import type { JobDescriptionUpdateState } from "./job-description-update-state";
import type { JobListState } from "./job-list-state";
import type { JobRequestScope } from "./job-request-scope";
import { sameProjectRequestScope } from "./project-request-scope";
import type { SelectedJob, SelectedJobState } from "./selected-job-state";

export type JobDescriptionUpdateStartAdmission =
  | Readonly<{
      status: "ready";
      credential: ImportedSigningCredential;
      scope: JobRequestScope;
      selectedJob: SelectedJob;
      previousUpdate: JobDescriptionUpdateResolvedCandidate;
    }>
  | Readonly<{ status: "blocked" }>;

/** Admit a replacement after reconciliation, as required by the API's JOB_DESCRIPTION_UPDATE_ROUTE description. */
export function jobDescriptionUpdateStartAdmission({
  credential,
  credentialImportRunning,
  apiOrigin,
  scope,
  selectedJob,
  jobList,
  update,
  credentialIsUsable
}: Readonly<{
  credential: ImportedSigningCredential | null;
  credentialImportRunning: boolean;
  apiOrigin: string;
  scope: JobRequestScope | undefined;
  selectedJob: SelectedJobState;
  jobList: JobListState;
  update: JobDescriptionUpdateState;
  credentialIsUsable: (
    credential: ImportedSigningCredential | null,
    apiOrigin: string
  ) => boolean;
}>): JobDescriptionUpdateStartAdmission {
  if (
    credential === null ||
    credentialImportRunning ||
    scope === undefined ||
    apiOrigin !== scope.apiOrigin ||
    selectedJob === undefined ||
    selectedJob.observation !== "current" ||
    selectedJob.target.selection !== scope.jobRef ||
    !sameProjectRequestScope(selectedJob.target.scope, scope) ||
    !credentialIsUsable(credential, scope.apiOrigin) ||
    jobList.status === "running" ||
    update.status === "preparing" ||
    update.status === "running" ||
    update.status === "unconfirmed" ||
    update.status === "not-tracked"
  ) {
    return Object.freeze({ status: "blocked" });
  }
  return Object.freeze({
    status: "ready",
    credential,
    scope,
    selectedJob,
    previousUpdate: update
  });
}
