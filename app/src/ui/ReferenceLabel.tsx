import { CapAlignedSymbol } from "./CapAlignedSymbol";
import { METADATA_LABELS } from "./resource-presentation";

/** Compact reference caption with a stable accessible name and font-independent arrow. */
export function ReferenceLabel() {
  return <span data-reference-label role="img" aria-label={METADATA_LABELS.reference} title={METADATA_LABELS.reference}>
    <CapAlignedSymbol><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round"><path d="M4 12h16m-6-6 6 6-6 6" /></svg></CapAlignedSymbol>
  </span>;
}
