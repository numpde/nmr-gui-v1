import type { ReactNode } from "react";

export function ColumnSymbolButton({
  className,
  label,
  symbol,
  busy,
  disabled,
  onClick
}: Readonly<{
  className?: string;
  label: string;
  symbol: ReactNode;
  busy: boolean;
  disabled: boolean;
  onClick: () => void;
}>) {
  return (
    <button
      className={`column-workspace__symbol-action${
        className === undefined ? "" : ` ${className}`
      }`}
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
