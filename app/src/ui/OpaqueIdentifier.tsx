import { CopyValueButton } from "./CopyValueButton";
import "./opaque-identifier.css";

const MAX_COMPACT_IDENTIFIER_LENGTH = 34;
const MIN_VISIBLE_PAYLOAD_EDGE_LENGTH = 3;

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
  const ellipsis = compactValue.indexOf("…");
  const leadingValue = ellipsis < 0
    ? compactValue
    : compactValue.slice(0, ellipsis);
  const trailingValue = ellipsis < 0
    ? ""
    : compactValue.slice(ellipsis);
  return (
    <span
      className="opaque-identifier"
      data-value-compacted={compacted ? "true" : undefined}
    >
      <code className="opaque-identifier-value" title={value} aria-label={value}>
        <span className="opaque-identifier-value__leading">
          {leadingValue}
        </span>
        {trailingValue === "" ? null : (
          <span className="opaque-identifier-value__trailing">
            {trailingValue}
          </span>
        )}
      </code>
      {copy === "always" || (copy === "when-compacted" && compacted) ? (
        <CopyValueButton value={value} label={label} />
      ) : null}
    </span>
  );
}

export function compactOpaqueIdentifier(value: string): string {
  const characters = Array.from(value);
  if (characters.length <= MAX_COMPACT_IDENTIFIER_LENGTH) return value;

  const separator = characters.lastIndexOf(":");
  const prefix = separator < 0 ? [] : characters.slice(0, separator + 1);
  const payload = separator < 0 ? characters : characters.slice(separator + 1);
  const minimumPrefixedLength = prefix.length + 1 +
    (2 * MIN_VISIBLE_PAYLOAD_EDGE_LENGTH);
  const retainedPrefix = minimumPrefixedLength <= MAX_COMPACT_IDENTIFIER_LENGTH
    ? prefix
    : [];
  const source = retainedPrefix.length === 0 ? characters : payload;
  const visibleLength = MAX_COMPACT_IDENTIFIER_LENGTH -
    retainedPrefix.length - 1;
  const leadingLength = Math.ceil(visibleLength / 2);
  const trailingLength = Math.floor(visibleLength / 2);
  return `${retainedPrefix.join("")}${
    source.slice(0, leadingLength).join("")
  }…${source.slice(-trailingLength).join("")}`;
}
