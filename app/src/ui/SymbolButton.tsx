import "./symbol-button.css";
import {
  forwardRef,
  type MouseEventHandler,
  type ReactNode
} from "react";
import { AdmittedButton } from "./AdmittedButton";

type SymbolButtonBaseProps = Readonly<{
  className?: string;
  label: string;
  tooltip?: string;
  symbol: ReactNode;
  disabled: boolean;
  "aria-describedby"?: string;
  "data-notification-id"?: string;
}>;

type SymbolButtonProps = SymbolButtonBaseProps & (
  | Readonly<{
      blocked: true;
      busy: boolean;
      onClick?: never;
    }>
  | Readonly<{
      blocked?: false;
      busy: true;
      onClick?: never;
    }>
  | Readonly<{
      blocked?: false;
      busy: boolean;
      onClick: MouseEventHandler<HTMLButtonElement>;
    }>
  | Readonly<{
      blocked?: false;
      busy: false;
      disabled: true;
      onClick?: never;
    }>
);

export const SymbolButton = forwardRef<
  HTMLButtonElement,
  SymbolButtonProps
>(function SymbolButton({
  className,
  label,
  tooltip,
  symbol,
  busy,
  disabled,
  blocked = false,
  onClick,
  "aria-describedby": ariaDescribedBy,
  "data-notification-id": notificationId
}, ref) {
  const content = <ActionSymbol busy={busy} symbol={symbol} />;
  const buttonProps = {
    ref,
    className: `symbol-button${
      className === undefined ? "" : ` ${className}`
    }`,
    "aria-label": label,
    "aria-busy": busy,
    title: tooltip ?? label,
    disabled,
    "aria-describedby": ariaDescribedBy,
    "data-notification-id": notificationId
  } as const;
  const admission = blocked
    ? { blocked: true, busy } as const
    : onClick !== undefined
      ? { blocked: false, busy, onClick } as const
      : disabled
        ? { disabled: true } as const
        : { busy: true } as const;
  return <AdmittedButton {...buttonProps} {...admission}>
    {content}
  </AdmittedButton>;
});

export function ActionSymbol({
  busy,
  symbol
}: Readonly<{ busy: boolean; symbol: ReactNode }>) {
  return <span
    aria-hidden="true"
    className={busy ? "action-symbol--busy" : undefined}
  >{busy ? "↻" : symbol}</span>;
}
