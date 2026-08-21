import { useLayoutEffect, useRef, useState } from "react";

type CopyStatus = "idle" | "copied" | "failed";
type CopyResult = Readonly<{
  value: string;
  status: Exclude<CopyStatus, "idle">;
}>;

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
  const [copyResult, setCopyResult] = useState<CopyResult | null>(null);
  const copyStatus: CopyStatus = copyResult?.value === value
    ? copyResult.status
    : "idle";
  useLayoutEffect(() => {
    latestAttemptRef.current += 1;
    setCopyResult(null);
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
        setCopyResult({ value, status: "copied" });
      }
    } catch {
      if (latestAttemptRef.current === attempt) {
        setCopyResult({ value, status: "failed" });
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
