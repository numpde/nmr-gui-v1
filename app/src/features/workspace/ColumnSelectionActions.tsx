import { SaveIcon, ResetIcon } from "../../ui/EditActionIcons";
import { DetailCardActions } from "../../ui/DetailCardHeader";
import { SymbolButton } from "../../ui/SymbolButton";

export function ColumnSelectionActions({
  label, mode, busy, disabled, onAction, onCancel, disabledReason
}: Readonly<{
  label: string;
  disabledReason?: string | undefined;
  mode: "load" | "edit" | "save";
  busy: boolean;
  disabled: boolean;
  onAction: () => void;
  onCancel: () => void;
}>) {
  const verb = mode === "load" ? "Load" : mode === "edit" ? "Edit" : "Save";
  return <DetailCardActions>
    <SymbolButton label={`${verb} ${label}`}
      symbol={mode === "load" ? <svg viewBox="0 0 24 24"><path d="M19 7v5h-5M19 12a7 7 0 1 0-2 4.9" /></svg>
        : mode === "edit" ? <svg viewBox="0 0 24 24"><path d="m4 20 4.5-1 10-10-3.5-3.5-10 10zM13.5 7l3.5 3.5" /></svg>
        : <SaveIcon />}
      {...(disabledReason === undefined ? {} : { tooltip: disabledReason })}
      busy={busy} disabled={disabled} onClick={onAction} />
    {mode === "save" ? <SymbolButton label={`Cancel ${label} edit`}
      symbol={<ResetIcon />}
      busy={false} disabled={busy} onClick={onCancel} /> : null}
  </DetailCardActions>;
}
