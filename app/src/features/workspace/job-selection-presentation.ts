import type { SelectedJob } from "./selected-job-state";
import { jobSelectionEditBlock, type JobSelectionEditBlock } from "./job-selection-edit";

export function jobSelectionEditBlockMessage(block: JobSelectionEditBlock): string {
  switch (block) {
    case "no-job": return "Select a Job before changing its selections.";
    case "cancelled": return "This Job is cancelled. Its upload and provider selections cannot be changed. Create a new Job to use a different selection.";
    case "stale-job": return "Refresh Jobs before changing this Job’s attachments or providers.";
  }
}

export function jobSelectionEditDisabledReason(job: SelectedJob | undefined): string | undefined {
  const block = jobSelectionEditBlock(job);
  return block === undefined ? undefined : jobSelectionEditBlockMessage(block);
}

export function jobSelectionChoiceLabel(reference: string): string {
  return `Use ${reference} for this Job`;
}
