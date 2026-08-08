import { useEffect, useState } from "react";

type CopyStatus = "idle" | "copied" | "failed";

export function OpaqueIdentifier({
  value,
  label
}: {
  value: string;
  label: string;
}) {
  const [copyStatus, setCopyStatus] = useState<CopyStatus>("idle");
  useEffect(() => setCopyStatus("idle"), [value]);

  async function copyExactValue() {
    try {
      if (navigator.clipboard === undefined) {
        throw new Error("Clipboard API unavailable.");
      }
      await navigator.clipboard.writeText(value);
      setCopyStatus("copied");
    } catch {
      setCopyStatus("failed");
    }
  }

  return (
    <span className="opaque-identifier">
      <code title={value} aria-label={value}>
        {compactOpaqueIdentifier(value)}
      </code>
      <button
        type="button"
        className="opaque-identifier-copy"
        aria-label={`Copy ${label}`}
        title={`Copy ${label}`}
        onClick={() => void copyExactValue()}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect x="8" y="8" width="11" height="12" rx="1.5" />
          <path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v11A1.5 1.5 0 0 0 5.5 18H8" />
        </svg>
        <span className="opaque-identifier-copy-status" aria-live="polite">
          {copyStatus === "copied" ? "Copied" : copyStatus === "failed" ? "Copy failed" : "Copy"}
        </span>
      </button>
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
