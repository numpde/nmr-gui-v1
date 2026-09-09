import { DetailCardActions } from "../../ui/DetailCardHeader";
import { ColumnSymbolButton } from "./ColumnSymbolButton";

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
    <ColumnSymbolButton label={`${verb} ${label}`}
      symbol={mode === "load" ? <svg viewBox="0 0 24 24"><path d="M19 7v5h-5M19 12a7 7 0 1 0-2 4.9" /></svg>
        : mode === "edit" ? <svg viewBox="0 0 24 24"><path d="m4 20 4.5-1 10-10-3.5-3.5-10 10zM13.5 7l3.5 3.5" /></svg>
        : <svg viewBox="0 0 24 24"><path d="M5 3h11l3 3v15H5z" /><path d="M8 3v6h8V3M8 21v-8h8v8" /></svg>}
      {...(disabledReason === undefined ? {} : { tooltip: disabledReason })}
      busy={busy} disabled={disabled} onClick={onAction} />
    {mode === "save" ? <ColumnSymbolButton label={`Cancel ${label} edit`}
      symbol={<svg viewBox="0 0 24 24"><path d="m9 7-5 5 5 5" /><path d="M5 12h8a6 6 0 0 1 6 6" /></svg>}
      busy={false} disabled={busy} onClick={onCancel} /> : null}
  </DetailCardActions>;
}
