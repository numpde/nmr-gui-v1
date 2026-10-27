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

export type JobSelectionEditBlock = "no-job" | "cancelled" | "stale-job";

/** Names the admission block independently of its explanation. */
export function jobSelectionEditBlock(job: SelectedJob | undefined): JobSelectionEditBlock | undefined {
  if (job === undefined) return "no-job";
  if (!jobSelectionIsEditable(job.snapshot.state)) return "cancelled";
  if (job.observation !== "current") return "stale-job";
  return undefined;
}
