import { CopyValueButton } from "./CopyValueButton";

export function OpaqueIdentifier({
  value,
  label
}: {
  value: string;
  label: string;
}) {
  return (
    <span className="opaque-identifier">
      <code title={value} aria-label={value}>
        {compactOpaqueIdentifier(value)}
      </code>
      <CopyValueButton value={value} label={label} />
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
