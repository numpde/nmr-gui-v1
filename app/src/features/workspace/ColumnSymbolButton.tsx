import {
  forwardRef,
  type MouseEventHandler,
  type ReactNode
} from "react";

type ColumnSymbolButtonProps = Readonly<{
  className?: string;
  label: string;
  symbol: ReactNode;
  busy: boolean;
  disabled: boolean;
  onClick: MouseEventHandler<HTMLButtonElement>;
  "data-notification-id"?: string;
}>;

export const ColumnSymbolButton = forwardRef<
  HTMLButtonElement,
  ColumnSymbolButtonProps
>(function ColumnSymbolButton({
  className,
  label,
  symbol,
  busy,
  disabled,
  onClick,
  "data-notification-id": notificationId
}, ref) {
  return (
    <button
      ref={ref}
      className={`column-workspace__symbol-action${
        className === undefined ? "" : ` ${className}`
      }`}
      type="button"
      aria-label={label}
      title={label}
      aria-busy={busy}
      disabled={busy || disabled}
      data-notification-id={notificationId}
      onClick={onClick}
    >
      <span
        aria-hidden="true"
        className={busy ? "column-workspace__loading-symbol" : undefined}
      >{busy ? "↻" : symbol}</span>
    </button>
  );
});
