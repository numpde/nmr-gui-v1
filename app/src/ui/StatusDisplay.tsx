import type { ReactNode } from "react";
import { CapAlignedSymbol } from "./CapAlignedSymbol";

import "./status-display.css";

export const STATUS_MARK_PATHS = Object.freeze({
  edit: "M4 20l4-.8L20 7l-3-3L5 16zM14.5 6.5l3 3",
  progress: "M12 3a9 9 0 1 1-9 9 9 9 0 0 1 9-9z",
  success: "M4 12l5 5L20 6",
  failure: "M6 6l12 12M18 6L6 18",
  unknown: "M9 9a3 3 0 1 1 5 2.2c-1.2 1-2 1.5-2 3M12 18h.01",
  empty: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM6 18L18 6",
  play: "m8 5 11 7-11 7z",
  pause: "M8 5v14M16 5v14"
});

export type StatusMarkKind = keyof typeof STATUS_MARK_PATHS;

export function StatusMark({
  kind,
  className
}: Readonly<{
  kind: StatusMarkKind;
  className?: string;
}>) {
  return <span
    aria-hidden="true"
    className={className === undefined
      ? "status-mark"
      : `status-mark ${className}`}
    data-status-mark={kind}
  ><svg viewBox="0 0 24 24"><path d={STATUS_MARK_PATHS[kind]} /></svg></span>;
}

export function StatusDisplay({
  mark,
  label,
  title
}: Readonly<{
  mark?: StatusMarkKind;
  label: ReactNode;
  title?: string;
}>) {
  return <span className="status-display" title={title}>
    {mark === undefined
      ? null
      : <CapAlignedSymbol><StatusMark kind={mark} /></CapAlignedSymbol>}
    <span>{label}</span>
  </span>;
}

export function StatusIcon({
  mark,
  label,
  className
}: Readonly<{
  mark: StatusMarkKind;
  label: string;
  className?: string;
}>) {
  return <span
    aria-label={label}
    className={className}
    role="img"
    title={label}
  >
    <StatusMark kind={mark} />
  </span>;
}
