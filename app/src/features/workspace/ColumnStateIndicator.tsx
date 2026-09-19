import "../../ui/symbol-button.css";
import { StatusMark } from "../../ui/StatusDisplay";

type ColumnStateIndicatorProps = Readonly<{
  kind: "empty" | "loading" | "unknown";
  label: string;
}>;

type ColumnCollectionStateKind = "empty" | "loading" | "unknown" | null;

/** Maps a collection's read evidence to one mutually exclusive placeholder. */
export function columnCollectionState({
  current,
  loading,
  succeeded,
  shownCount
}: Readonly<{
  current: boolean;
  loading: boolean;
  succeeded: boolean;
  shownCount: number;
}>): ColumnCollectionStateKind {
  if (shownCount > 0) return null;
  if (!current) return "unknown";
  if (loading) return "loading";
  if (succeeded) return "empty";
  return null;
}

export function ColumnCollectionState({
  current,
  loading,
  succeeded,
  shownCount,
  labels
}: Readonly<{
  current: boolean;
  loading: boolean;
  succeeded: boolean;
  shownCount: number;
  labels: Readonly<Record<Exclude<ColumnCollectionStateKind, null>, string>>;
}>) {
  const kind = columnCollectionState({
    current,
    loading,
    succeeded,
    shownCount
  });
  return kind === null
    ? null
    : <ColumnStateIndicator kind={kind} label={labels[kind]} />;
}

/** Presents a column's non-content state without displaying explanatory prose. */
export function ColumnStateIndicator({
  kind,
  label
}: ColumnStateIndicatorProps) {
  return (
    <p className="column-workspace__state-indicator" role="status">
      <ColumnStateSymbol kind={kind} label={label} />
    </p>
  );
}

export function ColumnStateSymbol({
  kind,
  label
}: ColumnStateIndicatorProps) {
  const loading = kind === "loading";
  return (
    <>
      {loading
        ? <StatusMark
            kind="progress"
            className="action-symbol--busy"
          />
        : <span aria-hidden="true">{kind === "empty" ? "∅" : "?"}</span>}
      <span className="column-workspace__state-label">{label}</span>
    </>
  );
}
