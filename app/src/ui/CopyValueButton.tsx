import { useLayoutEffect, useRef, useState } from "react";
import "./copy-value-button.css";

type CopyStatus = "idle" | "copied" | "failed";

export function CopyValueButton({
  value,
  label,
  compact = false
}: {
  value: string;
  label: string;
  compact?: boolean;
}) {
  const latestAttemptRef = useRef(0);
  const [copyStatus, setCopyStatus] = useState<CopyStatus>("idle");
  useLayoutEffect(() => {
    latestAttemptRef.current += 1;
    setCopyStatus("idle");
  }, [value]);

  async function copyExactValue() {
    const attempt = latestAttemptRef.current + 1;
    latestAttemptRef.current = attempt;
    try {
      if (navigator.clipboard === undefined) {
        throw new Error("Clipboard API unavailable.");
      }
      await navigator.clipboard.writeText(value);
      if (latestAttemptRef.current === attempt) {
        setCopyStatus("copied");
      }
    } catch {
      if (latestAttemptRef.current === attempt) {
        setCopyStatus("failed");
      }
    }
  }

  return (
    <button
      type="button"
      className={compact
        ? "copy-value-button copy-value-button--compact"
        : "copy-value-button"}
      aria-label={`Copy ${label}`}
      title={`Copy ${label}`}
      onClick={() => void copyExactValue()}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect x="8" y="8" width="11" height="12" rx="1.5" />
        <path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v11A1.5 1.5 0 0 0 5.5 18H8" />
      </svg>
      <span className="copy-value-button-status" aria-live="polite">
        {copyStatus === "copied" ? "Copied" : copyStatus === "failed" ? "Copy failed" : "Copy"}
      </span>
    </button>
  );
}
