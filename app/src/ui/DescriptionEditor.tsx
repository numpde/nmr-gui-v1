import type { ReactNode, Ref } from "react";
import { DescriptionField, type DescriptionFieldProps } from "./DescriptionField";
import { DetailCardActions } from "./DetailCardHeader";
import { SymbolButton } from "./SymbolButton";
import { ResetIcon, SaveIcon } from "./EditActionIcons";

/** Shares field and action presentation; the caller owns admission and effects. */
export function DescriptionEditor({ field, busy, saveDisabled, resetDisabled, save, reset, inputRef, children }: Readonly<{
  field: DescriptionFieldProps;
  busy: boolean;
  saveDisabled: boolean;
  resetDisabled: boolean;
  save: () => void;
  reset: () => void;
  inputRef?: Ref<HTMLTextAreaElement>;
  children?: ReactNode;
}>) {
  return <div className="description-editor">
    <DescriptionField {...field} ref={inputRef} />
    <DetailCardActions>
      <SymbolButton label="Save description" symbol={<SaveIcon />} busy={busy} disabled={saveDisabled} onClick={save} />
      <SymbolButton label="Reset" symbol={<ResetIcon />} busy={false} disabled={resetDisabled} onClick={reset} />
    </DetailCardActions>
    {children}
  </div>;
}
