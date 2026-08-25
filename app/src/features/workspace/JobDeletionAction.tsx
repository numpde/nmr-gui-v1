import { ArmedDestructiveAction } from "../../ui/ArmedDestructiveAction";
import { ColumnArmedSymbolButton } from "./ColumnArmedSymbolButton";
import {
  selectedJobResourceKey,
  type SelectedJob
} from "./selected-job-state";

export function JobDeletionAction({
  candidate,
  onDelete,
  blocked = false,
  reserveLabelWidth = false,
  compact = false
}: Readonly<{
  candidate: SelectedJob;
  onDelete: (candidate: SelectedJob) => void;
  blocked?: boolean;
  reserveLabelWidth?: boolean;
  compact?: boolean;
}>) {
  if (compact) {
    return <ColumnArmedSymbolButton
      key={selectedJobResourceKey(candidate)}
      label="Delete Job"
      confirmationLabel="Delete Job?"
      symbol={<DeleteJobIcon />}
      blocked={blocked}
      onConfirm={() => onDelete(candidate)}
    />;
  }
  return (
    <ArmedDestructiveAction
      key={selectedJobResourceKey(candidate)}
      label="Delete Job"
      confirmationLabel="Delete Job?"
      blocked={blocked}
      reserveLabelWidth={reserveLabelWidth}
      onConfirm={() => onDelete(candidate)}
    />
  );
}

function DeleteJobIcon() {
  return <svg viewBox="0 0 24 24">
    <path d="M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13M10 10v7M14 10v7" />
  </svg>;
}
