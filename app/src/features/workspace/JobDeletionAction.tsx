import { ArmedDestructiveAction } from "../../ui/ArmedDestructiveAction";
import {
  selectedJobResourceKey,
  type SelectedJob
} from "./selected-job-state";

export function JobDeletionAction({
  candidate,
  onDelete
}: Readonly<{
  candidate: SelectedJob;
  onDelete: (candidate: SelectedJob) => void;
}>) {
  return (
    <ArmedDestructiveAction
      key={selectedJobResourceKey(candidate)}
      label="Delete Job"
      confirmationLabel="Delete Job?"
      onConfirm={() => onDelete(candidate)}
    />
  );
}
