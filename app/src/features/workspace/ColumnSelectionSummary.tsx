import { SymbolButton } from "../../ui/SymbolButton";
import { navigateToWorkspaceMember } from "./workspace-member-navigation";
import { workspaceMemberId } from "./workspace-member-id";
import "./column-selection-summary.css";
import { ColumnOpaqueIdentifier } from "./ColumnOpaqueIdentifier";
import { ProgressiveText } from "./ProgressiveText";

export type ColumnSelectionMember = Readonly<{ reference: string; label?: string | undefined }>;

/** Lists complete membership; a missing description never hides a selected reference. */
export function ColumnSelectionSummary({ members, noun, navigateMembers = false }: Readonly<{
  members: readonly ColumnSelectionMember[];
  noun: "provider" | "upload";
  navigateMembers?: boolean;
}>) {
  if (members.length === 0) return <span>No {noun}s selected.</span>;
  const items = members.map(({ reference, label }) => ({
    reference, label: label === undefined || label.trim() === "" ? reference : label
  }));
  return <ul className="column-selection-members" aria-label={`Selected ${noun}s`}>
    {items.map(({ reference, label }) => {
      const duplicateLabel = items.some((other) => other.reference !== reference && other.label === label);
      const identifier = <ColumnOpaqueIdentifier value={reference} label={`${noun} reference`} copy="never" />;
      const destinationId = workspaceMemberId(noun, reference);
      return <li key={reference} title={reference}>
        <div className="column-selection-member__label">
          {label === reference ? identifier : <>
            <ProgressiveText text={label} label={`${noun} description for ${reference}`} />
            {duplicateLabel ? identifier : null}
          </>}
        </div>
        {navigateMembers ? <SymbolButton
          className="column-selection-member__navigation"
          tooltip={`Go to ${noun}`}
          label={`Go to ${noun}: ${label}${duplicateLabel ? ` (${reference})` : ""}`}
          symbol={<svg viewBox="0 0 24 24"><path d="M5 12h14m-6-6 6 6-6 6" /></svg>}
          busy={false}
          disabled={false}
          onClick={() => navigateToWorkspaceMember(destinationId)}
        /> : null}
      </li>;
    })}
  </ul>;
}
