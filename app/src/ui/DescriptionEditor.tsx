import { useEffect, useRef, type ReactNode } from "react";
import { DescriptionField, type DescriptionFieldProps } from "./DescriptionField";
import { DetailCardActions } from "./DetailCardHeader";
import { SymbolButton } from "./SymbolButton";
import { OperationInterruptionButton } from "./OperationInterruptionButton";
import { ResetIcon, SaveIcon } from "./EditActionIcons";

/** Shares field, action presentation and focus; the caller owns admission and mutation effects. */
export function DescriptionEditor({ field, busy, saveDisabled, resetDisabled, save, reset, restoreAttempted = null, remoteDescription, interruption, children }: Readonly<{
  field: DescriptionFieldProps;
  busy: boolean;
  saveDisabled: boolean;
  resetDisabled: boolean;
  save: () => void;
  reset: () => void;
  restoreAttempted?: (() => void) | null;
  remoteDescription?: string;
  interruption?: Readonly<{ label: string; onClick: () => void }> | undefined;
  children?: ReactNode;
}>) {
  const ownerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (field.invalid && ownerRef.current?.contains(document.activeElement)) inputRef.current?.focus();
  }, [field.invalid]);
  return <div className="description-editor" ref={ownerRef}>
    <DescriptionField {...field} ref={inputRef} />
    <DetailCardActions>
      <SymbolButton label="Save description" symbol={<SaveIcon />} busy={busy} disabled={saveDisabled} onClick={() => {
        save();
        if (field.invalid) inputRef.current?.focus();
      }} />
      <SymbolButton label="Reset to saved description" symbol={<ResetIcon />} busy={false} disabled={resetDisabled} onClick={reset} />
      {interruption === undefined ? null : <OperationInterruptionButton {...interruption} />}
    </DetailCardActions>
    {restoreAttempted === null ? null :
      <SymbolButton
        label="Restore attempted text to editor"
        symbol="↶"
        disabled={false}
        busy={false}
        onClick={restoreAttempted}
      />}
    {remoteDescription === undefined ? null : <p>
      The last observed saved description is: {remoteDescription}. Your draft is still in the editor; saving submits it as a replacement.
    </p>}
    {children}
  </div>;
}
