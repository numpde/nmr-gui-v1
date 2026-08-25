import "./status-display.css";

const STATUS_MARK = Object.freeze({
  play: "▶",
  pause: "‖",
  progress: "◌",
  success: "✓",
  failure: "✕"
});

export type StatusMarkKind = keyof typeof STATUS_MARK;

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
  >{STATUS_MARK[kind]}</span>;
}

export function StatusDisplay({
  mark,
  label
}: Readonly<{
  mark?: StatusMarkKind;
  label: string;
}>) {
  return <span className="status-display">
    {mark === undefined
      ? null
      : <StatusMark kind={mark} className="status-display__mark" />}
    <span>{label}</span>
  </span>;
}
