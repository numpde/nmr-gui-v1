import "./symbol-button.css";
import {
  forwardRef,
  type ButtonHTMLAttributes,
  type MouseEventHandler,
  type ReactElement
} from "react";
import { AdmittedButton } from "./AdmittedButton";

export const ACTION_SYMBOL_PATHS = Object.freeze({
  "+": "M12 5v14M5 12h14",
  "×": "M6 6l12 12M18 6L6 18",
  "✓": "M4 12l5 5L20 6",
  "↑": "M12 20V4M5 11l7-7 7 7",
  "↓": "M12 4v16M5 13l7 7 7-7",
  "↶": "M4 10h6M4 10l4-4M4 10a8 8 0 1 1 2 8",
  "↻": "M20 7v5h-5M20 12a8 8 0 1 0-2 5",
  "▶": "m8 5 11 7-11 7z"
});

export type ActionSymbolValue = keyof typeof ACTION_SYMBOL_PATHS | ReactElement;

type SymbolButtonBaseProps = Readonly<Omit<ButtonHTMLAttributes<HTMLButtonElement>,
  "children" | "onClick" | "disabled" | "aria-label" | "title"
> & {
  label: string;
  tooltip?: string;
  symbol: ActionSymbolValue;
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
}: Readonly<{ busy: boolean; symbol: ActionSymbolValue }>) {
  const mark = busy ? "↻" : symbol;
  return <span
    aria-hidden="true"
    className={busy ? "action-symbol--busy" : undefined}
  >{typeof mark === "string"
      ? <svg viewBox="0 0 24 24"><path d={ACTION_SYMBOL_PATHS[mark]} /></svg>
      : mark}</span>;
}
