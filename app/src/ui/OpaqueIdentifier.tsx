import { useId, useLayoutEffect, useRef, useState } from "react";
import { CopyValueButton } from "./CopyValueButton";
import { DisclosureButton } from "./DisclosureButton";
import "./opaque-identifier.css";

const RETAINED_SUFFIX_LENGTH = 4;

/** Keeps the complete identifier in the DOM; only the browser abbreviates it. */
export function OpaqueIdentifier({ value, label, copy = "always", abbreviate = true }: {
  value: string;
  label: string;
  copy?: "always" | "when-compacted" | "never";
  /** Linked text wraps fully to avoid embedding disclosure controls in a link. */
  abbreviate?: boolean;
}) {
  const characters = Array.from(value);
  const split = Math.max(0, characters.length - RETAINED_SUFFIX_LENGTH);
  const leading = useRef<HTMLSpanElement>(null);
  const contentId = useId();
  const [compacted, setCompacted] = useState(false);
  const [expanded, setExpanded] = useState(false);

  useLayoutEffect(() => { setExpanded(false); }, [value, abbreviate]);
  useLayoutEffect(() => {
    const element = leading.current;
    if (!abbreviate) { setCompacted(false); return; }
    // Expanded text wraps, so it cannot tell us whether the preview needs controls.
    if (element === null || expanded) return;
    const measure = () => setCompacted(element.scrollWidth > element.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [value, expanded, abbreviate]);

  return <span className="opaque-identifier" data-expanded={expanded || !abbreviate ? "true" : undefined}>
    <code id={contentId} className="opaque-identifier-value" aria-label={value}>
      <span ref={leading} className="opaque-identifier-value__leading">{characters.slice(0, split).join("")}</span>
      <span className="opaque-identifier-value__trailing">{characters.slice(split).join("")}</span>
    </code>
    <span className="opaque-identifier__actions">
      {compacted || expanded ? <DisclosureButton
        label={`${expanded ? "Collapse" : "Show full"} ${label}`}
        contentId={contentId} expanded={expanded} action={expanded ? "collapse" : "expand"}
        onClick={() => setExpanded(current => !current)}
      /> : null}
      {copy === "always" || (copy === "when-compacted" && compacted)
        ? <CopyValueButton value={value} label={label} /> : null}
    </span>
  </span>;
}
