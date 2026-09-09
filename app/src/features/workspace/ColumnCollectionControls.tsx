import { ColumnSymbolButton } from "./ColumnSymbolButton";

export function ColumnRefreshButton({
  label,
  busy,
  disabled,
  onClick
}: Readonly<{
  label: string;
  busy: boolean;
  disabled: boolean;
  onClick: () => void;
}>) {
  return (
    <ColumnSymbolButton
      label={label}
      symbol="↻"
      busy={busy}
      disabled={disabled}
      onClick={onClick}
    />
  );
}

export function ColumnContinuationButton({
  label,
  available,
  busy,
  blocked = false,
  onClick
}: Readonly<{
  label: string;
  available: boolean;
  busy: boolean;
  blocked?: boolean;
  onClick: () => void;
}>) {
  if (!available && !busy) return null;
  return (
    <ColumnSymbolButton
      label={label}
      symbol="↓"
      busy={busy}
      disabled={blocked}
      onClick={onClick}
    />
  );
}

