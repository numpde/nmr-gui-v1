import { ArmedDestructiveAction } from "../../ui/ArmedDestructiveAction";
import {
  selectedJobResourceKey,
  type SelectedJob
} from "./selected-job-state";

export function JobDeletionAction({
  candidate,
  onDelete,
  reserveLabelWidth = false
}: Readonly<{
  candidate: SelectedJob;
  onDelete: (candidate: SelectedJob) => void;
  reserveLabelWidth?: boolean;
}>) {
  return (
    <ArmedDestructiveAction
      key={selectedJobResourceKey(candidate)}
      label="Delete Job"
      confirmationLabel="Delete Job?"
      reserveLabelWidth={reserveLabelWidth}
      onConfirm={() => onDelete(candidate)}
    />
  );
}
