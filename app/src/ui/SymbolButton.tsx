import "./symbol-button.css";
import {
  forwardRef,
  type ButtonHTMLAttributes,
  type MouseEventHandler,
  type ReactNode
} from "react";
import { AdmittedButton } from "./AdmittedButton";

type SymbolButtonBaseProps = Readonly<Omit<ButtonHTMLAttributes<HTMLButtonElement>,
  "children" | "onClick" | "disabled" | "aria-label" | "title"
> & {
  label: string;
  tooltip?: string;
  symbol: ReactNode;
  disabled: boolean;
  "data-notification-id"?: string;
}>;

type SymbolButtonProps = SymbolButtonBaseProps & (
  | Readonly<{
      type: "submit";
      blocked?: false;
      busy: false;
      onClick?: never;
    }>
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
  "aria-busy": ariaBusy = busy,
  disabled,
  blocked = false,
  onClick,
  "aria-describedby": ariaDescribedBy,
  "data-notification-id": notificationId,
  ...nativeProps
}, ref) {
  const content = <ActionSymbol busy={ariaBusy === true || ariaBusy === "true"} symbol={symbol} />;
  const buttonProps = {
    ...nativeProps,
    ref,
    className: `symbol-button${
      className === undefined ? "" : ` ${className}`
    }`,
    "aria-label": label,
    "aria-busy": ariaBusy,
    title: tooltip ?? label,
    disabled,
    "aria-describedby": ariaDescribedBy,
    "data-notification-id": notificationId
  } as const;
  const admission = blocked
    ? { blocked: true, busy } as const
    : onClick !== undefined
      ? { blocked: false, busy, onClick } as const
      : nativeProps.type === "submit" && !busy
        ? { type: "submit", busy: false } as const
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
