import type { ReactNode } from "react";
import { DescriptionField, type DescriptionFieldProps } from "./DescriptionField";
import { DetailCardActions } from "./DetailCardHeader";
import { SymbolButton } from "./SymbolButton";
import { ResetIcon, SaveIcon } from "./EditActionIcons";

/** Shares field and action presentation; the caller owns admission and effects. */
export function DescriptionEditor({ field, busy, saveDisabled, resetDisabled, save, reset, children }: Readonly<{
  field: DescriptionFieldProps;
  busy: boolean;
  saveDisabled: boolean;
  resetDisabled: boolean;
  save: () => void;
  reset: () => void;
  children?: ReactNode;
}>) {
  return <div className="description-editor">
    <DescriptionField {...field} />
    <DetailCardActions>
      <SymbolButton label="Save description" symbol={<SaveIcon />} busy={busy} disabled={saveDisabled} onClick={save} />
      <SymbolButton label="Reset" symbol={<ResetIcon />} busy={false} disabled={resetDisabled} onClick={reset} />
    </DetailCardActions>
    {children}
  </div>;
}
