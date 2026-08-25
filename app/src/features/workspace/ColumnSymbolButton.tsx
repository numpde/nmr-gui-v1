import type { ReactNode } from "react";

export function ColumnSymbolButton({
  label,
  symbol,
  busy,
  disabled,
  onClick
}: Readonly<{
  label: string;
  symbol: ReactNode;
  busy: boolean;
  disabled: boolean;
  onClick: () => void;
}>) {
  return (
    <button
      className="column-workspace__symbol-action"
      type="button"
      aria-label={label}
      aria-busy={busy}
      disabled={busy || disabled}
      onClick={onClick}
    >
      <span
        aria-hidden="true"
        className={busy ? "column-workspace__loading-symbol" : undefined}
      >{busy ? "↻" : symbol}</span>
    </button>
  );
}
