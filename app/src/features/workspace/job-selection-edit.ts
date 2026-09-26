import { jobSelectionIsEditable } from "../../api/job-state";
import type { SelectedJob } from "./selected-job-state";
import { jobDescriptionUpdateLocksContext } from "./job-description-update-controller";
import { jobDeletionLocksContext } from "./job-deletion-state";
import { jobStateUpdateLocksContext } from "./job-state-update-workflow";
import type { WorkspaceSnapshot } from "./workspace-view";
import { jobProviderSelectionEditIsActive, type JobProviderSelectionWorkflow } from "./job-provider-selection-workflow";
import { jobUploadSetIsChanging, type JobUploadSetState } from "./job-upload-set-state";

/** Protects an unsaved selection and its save, while leaving recovery navigable. */
export function jobSelectionEditIsActive(
  providers: JobProviderSelectionWorkflow,
  uploads: JobUploadSetState
): boolean {
  return jobProviderSelectionEditIsActive(providers) ||
    uploads.view.status === "editing" || jobUploadSetIsChanging(uploads);
}

/** Starts an editor only while no other selection edit or context-locking Job operation is active. */
export function jobSelectionEditCanBegin(job: Pick<WorkspaceSnapshot["jobScoped"],
  "providerSelection" | "uploadSet" | "descriptionUpdate" | "deletion" | "stateUpdate"
> & Readonly<{ cancellation: Pick<WorkspaceSnapshot["jobScoped"]["cancellation"], "state"> }>
): boolean {
  const cancellation = job.cancellation.state.status;
  return !jobSelectionEditIsActive(job.providerSelection.workflow, job.uploadSet) &&
    !jobDescriptionUpdateLocksContext(job.descriptionUpdate) &&
    !jobDeletionLocksContext(job.deletion) &&
    !jobStateUpdateLocksContext(job.stateUpdate) &&
    cancellation !== "confirming" && cancellation !== "preparing" && cancellation !== "running";
}

/** Shares selection eligibility and its explanation across controls and request admission. */
export function jobSelectionEditDisabledReason(job: SelectedJob | undefined): string | undefined {
  if (job === undefined) return "Select a Job before changing its selections.";
  if (!jobSelectionIsEditable(job.snapshot.state)) {
    return "This Job is cancelled. Its upload and provider selections cannot be changed. Create a new Job to use a different selection.";
  }
  if (job.observation !== "current") return "Refresh Job details before changing its selections.";
  return undefined;
}
