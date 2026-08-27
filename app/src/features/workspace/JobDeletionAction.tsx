import { ArmedDestructiveAction } from "../../ui/ArmedDestructiveAction";
import { ColumnArmedSymbolButton } from "./ColumnArmedSymbolButton";
import { ColumnDeleteIcon } from "./ColumnDeleteIcon";
import {
  selectedJobResourceKey,
  type SelectedJob
} from "./selected-job-state";

export function JobDeletionAction({
  candidate,
  onDelete,
  blocked = false,
  busy = false,
  reserveLabelWidth = false,
  compact = false
}: Readonly<{
  candidate: SelectedJob;
  onDelete: (candidate: SelectedJob) => void;
  blocked?: boolean;
  busy?: boolean;
  reserveLabelWidth?: boolean;
  compact?: boolean;
}>) {
  if (compact) {
    return <ColumnArmedSymbolButton
      key={selectedJobResourceKey(candidate)}
      label="Delete Job"
      confirmationLabel="Delete Job?"
      symbol={<ColumnDeleteIcon />}
      blocked={blocked}
      busy={busy}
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
