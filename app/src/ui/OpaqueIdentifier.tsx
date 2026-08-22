import { CopyValueButton } from "./CopyValueButton";
import "./opaque-identifier.css";

export function OpaqueIdentifier({
  value,
  label,
  copy = "always"
}: {
  value: string;
  label: string;
  copy?: "always" | "when-compacted" | "never";
}) {
  const compactValue = compactOpaqueIdentifier(value);
  const compacted = compactValue !== value;
  return (
    <span
      className="opaque-identifier"
      data-value-compacted={compacted ? "true" : undefined}
    >
      <code className="opaque-identifier-value" title={value} aria-label={value}>
        {compactValue}
      </code>
      {copy === "always" || (copy === "when-compacted" && compacted) ? (
        <CopyValueButton value={value} label={label} />
      ) : null}
    </span>
  );
}

export function compactOpaqueIdentifier(value: string): string {
  const separator = value.lastIndexOf(":");
  const prefix = separator < 0 ? "" : value.slice(0, separator + 1);
  const payload = separator < 0 ? value : value.slice(separator + 1);
  if (payload.length > 24 && prefix.length <= 32) {
    return `${prefix}${payload.slice(0, 10)}…${payload.slice(-8)}`;
  }
  return value.length > 40
    ? `${value.slice(0, 22)}…${value.slice(-12)}`
    : value;
}
