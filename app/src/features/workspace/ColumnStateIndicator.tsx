type ColumnStateIndicatorProps = Readonly<{
  kind: "empty" | "loading";
  label: string;
  visible?: boolean;
}>;

/** Presents a column's non-content state without displaying explanatory prose. */
export function ColumnStateIndicator({
  kind,
  label,
  visible = true
}: ColumnStateIndicatorProps) {
  if (!visible) return null;
  const loading = kind === "loading";
  return (
    <p className="column-workspace__state-indicator" role="status">
      <span
        aria-hidden="true"
        className={loading
          ? "column-workspace__loading-symbol"
          : undefined}
      >{loading ? "↻" : "∅"}</span>
      <span className="column-workspace__state-label">{label}</span>
    </p>
  );
}
