import { ColumnOpaqueIdentifier } from "./ColumnOpaqueIdentifier";
import { ProgressiveText } from "./ProgressiveText";

export type ColumnSelectionMember = Readonly<{ reference: string; label?: string | undefined }>;

/** Lists complete membership; a missing description never hides a selected reference. */
export function ColumnSelectionSummary({ members, noun }: Readonly<{
  members: readonly ColumnSelectionMember[];
  noun: "provider" | "upload";
}>) {
  if (members.length === 0) return <span>No {noun}s selected.</span>;
  const items = members.map(({ reference, label }) => ({
    reference, label: label === undefined || label.trim() === "" ? reference : label
  }));
  return <ul className="column-selection-members" aria-label={`Selected ${noun}s`}>
    {items.map(({ reference, label }) => <li key={reference} title={reference}>
      {label === reference ? (
        <ColumnOpaqueIdentifier value={reference} label={`${noun} reference`} copy="never" />
      ) : <>
        <ProgressiveText text={label} label={`${noun} description for ${reference}`} />
        {items.some((other) => other.reference !== reference && other.label === label)
          ? <ColumnOpaqueIdentifier value={reference} label={`${noun} reference`} copy="never" /> : null}
      </>}
    </li>)}
  </ul>;
}
