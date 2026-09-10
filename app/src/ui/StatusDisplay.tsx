import type { ReactNode } from "react";

import "./status-display.css";

const STATUS_TEXT_MARK = Object.freeze({
  edit: "✎",
  progress: "◌",
  success: "✓",
  failure: "✕",
  unknown: "?"
});

export type StatusMarkKind = keyof typeof STATUS_TEXT_MARK | "play" | "pause";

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
  >{kind === "play" ? (
      <svg viewBox="0 0 24 24">
        <path d="m8 5 11 7-11 7z" />
      </svg>
    ) : kind === "pause" ? (
      <svg viewBox="0 0 24 24">
        <path d="M8 5v14M16 5v14" />
      </svg>
    ) : STATUS_TEXT_MARK[kind]}</span>;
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
      : <StatusMark kind={mark} className="status-display__mark" />}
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
