import { ArmedDestructiveAction } from "../../ui/ArmedDestructiveAction";
import {
  selectedJobResourceKey,
  type SelectedJob
} from "./selected-job-state";

export function JobDeletionAction({
  candidate,
  onDelete,
  blocked = false
}: Readonly<{
  candidate: SelectedJob;
  onDelete: (candidate: SelectedJob) => void;
  blocked?: boolean;
}>) {
  return (
    <ArmedDestructiveAction
      key={selectedJobResourceKey(candidate)}
      label="Delete Job"
      confirmationLabel="Delete Job?"
      blocked={blocked}
      onConfirm={() => onDelete(candidate)}
    />
  );
}
