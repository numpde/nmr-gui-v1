import { type CSSProperties, useId, useLayoutEffect, useRef, useState } from "react";
import { CopyValueButton } from "./CopyValueButton";
import { fitIdentifier, IDENTIFIER_ELLIPSIS, type IdentifierFit } from "./fit-identifier";
import { measureCapHeight } from "./measure-cap-height";
import "./opaque-identifier.css";

const COLLAPSED_WIDTH_EM = 24;
type Layout = { fit: IdentifierFit; preferredWidth?: number; collapsedWidth?: number; clipWidth?: number; suffixWidth?: number; capHeight: number | undefined };

function sameFit(first: IdentifierFit, second: IdentifierFit): boolean {
  return first.kind === second.kind && (first.kind !== "abbreviated" ||
    second.kind === "abbreviated" && first.leadingEnd === second.leadingEnd && first.trailingStart === second.trailingStart);
}

/** Owns width fitting and disclosure; copying always receives the unchanged value. */
export function OpaqueIdentifier({ value, label, copy = "always", abbreviate = true, onCopied }: {
  value: string;
  label: string;
  copy?: "always" | "never";
  onCopied?: () => void;
  /** Linked text wraps fully to avoid embedding disclosure controls in a link. */
  abbreviate?: boolean;
}) {
  const root = useRef<HTMLSpanElement>(null);
  const source = useRef<HTMLSpanElement>(null);
  const probe = useRef<HTMLSpanElement>(null);
  const actions = useRef<HTMLSpanElement>(null);
  const contentId = useId();
  const [layout, setLayout] = useState<Layout>({ fit: { kind: "wrapped" }, capHeight: undefined });
  const [expanded, setExpanded] = useState(false);
  const [focused, setFocused] = useState(false);

  useLayoutEffect(() => { setExpanded(false); }, [value, abbreviate]);
  useLayoutEffect(() => {
    const host = root.current!;
    const original = source.current!;
    const ruler = probe.current!;
    let visible = typeof IntersectionObserver === "undefined";
    let capContext: CanvasRenderingContext2D | null = null;
    const measure = (text: string) => {
      ruler.dataset.measureText = text;
      return Number.parseFloat(getComputedStyle(ruler).width);
    };
    const fit = () => {
      if (!visible) return;
      const width = host.getBoundingClientRect().width > 0 ? Number.parseFloat(getComputedStyle(host).width) : 0;
      if (width === 0) return;
      const sourceStyle = getComputedStyle(original);
      const naturalWidth = Number.parseFloat(sourceStyle.width);
      const gap = Number.parseFloat(getComputedStyle(host).columnGap);
      const actionWidth = actions.current === null ? 0 : Number.parseFloat(getComputedStyle(actions.current).width) + gap;
      // Round upward so layout quantization cannot re-abbreviate a complete value.
      const preferredWidth = Math.ceil(naturalWidth + actionWidth);
      const collapsedWidth = Math.min(preferredWidth,
        COLLAPSED_WIDTH_EM * Number.parseFloat(sourceStyle.fontSize));
      // Keep the collapsed fit stable while expansion uses the wider available box.
      const textWidth = Math.min(width, collapsedWidth) - actionWidth;
      const nextFit = abbreviate ? fitIdentifier(value, textWidth, measure) : { kind: "wrapped" } as const;
      const clipWidth = nextFit.kind === "abbreviated" ? Math.ceil(measure(value.slice(0, nextFit.leadingEnd) + IDENTIFIER_ELLIPSIS)) : undefined;
      const suffixWidth = nextFit.kind === "abbreviated" ? Math.ceil(measure(value.slice(nextFit.trailingStart))) : undefined;
      // Painted cap bounds can differ from the font metrics used by CSS cap units.
      if (copy !== "never") capContext ??= document.createElement("canvas").getContext("2d");
      const capHeight = copy === "never" ? undefined : measureCapHeight(capContext, sourceStyle);
      setLayout(previous => previous.preferredWidth === preferredWidth && previous.collapsedWidth === collapsedWidth &&
        previous.clipWidth === clipWidth && previous.suffixWidth === suffixWidth && previous.capHeight === capHeight && sameFit(previous.fit, nextFit)
        ? previous : { fit: nextFit, preferredWidth, collapsedWidth, ...(clipWidth === undefined ? {} : { clipWidth }), ...(suffixWidth === undefined ? {} : { suffixWidth }), capHeight });
    };
    fit();
    // Filtering can restore many cards at once. Fit only visible identifiers;
    // the existing single-line measuring state keeps offscreen content stable.
    const visibility = typeof IntersectionObserver === "undefined" ? undefined : new IntersectionObserver(entries => {
      visible = entries.some(entry => entry.isIntersecting);
      if (visible) fit();
    });
    visibility?.observe(host);
    document.fonts?.addEventListener("loadingdone", fit);
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(fit);
    observer?.observe(host);
    // Intrinsic size changes include font loading even when the column stays fixed.
    observer?.observe(original);
    if (actions.current !== null) observer?.observe(actions.current);
    return () => {
      observer?.disconnect();
      visibility?.disconnect();
      document.fonts?.removeEventListener("loadingdone", fit);
    };
  }, [value, copy, abbreviate]);

  const compacted = layout.fit.kind === "abbreviated" && !expanded;
  const measuring = abbreviate && layout.preferredWidth === undefined;
  const canToggle = layout.fit.kind === "abbreviated" || expanded;
  // Resizing must not remove the disclosure while its text has keyboard focus.
  const interactive = abbreviate && (canToggle || focused);
  const disclosureDescription = canToggle ? `${expanded ? "Collapse" : "Show full"} ${label}` : "The complete value is visible.";
  const leadingEnd = layout.fit.kind === "abbreviated" ? layout.fit.leadingEnd : value.length;
  const trailingStart = layout.fit.kind === "abbreviated" ? layout.fit.trailingStart : value.length;
  const content = <code id={contentId} className="opaque-identifier-value" aria-label={value}>
    <span className="opaque-identifier-value__clip">
      <span className="opaque-identifier-value__leading">{value.slice(0, leadingEnd)}</span>
      <span className="opaque-identifier-value__omission">{value.slice(leadingEnd, trailingStart)}</span>
    </span>
    <span className="opaque-identifier-value__trailing">{value.slice(trailingStart)}</span>
  </code>;
  const style: CSSProperties & { "--identifier-cap-height"?: string; "--identifier-clip-width"?: string; "--identifier-suffix-width"?: string } = { width: expanded || !abbreviate ? layout.preferredWidth : layout.collapsedWidth };
  if (layout.capHeight !== undefined) style["--identifier-cap-height"] = `${layout.capHeight}px`;
  if (layout.clipWidth !== undefined) style["--identifier-clip-width"] = `${layout.clipWidth}px`;
  if (layout.suffixWidth !== undefined) style["--identifier-suffix-width"] = `${layout.suffixWidth}px`;

  return <span ref={root} className="opaque-identifier" style={style} data-compacted={compacted ? "true" : undefined}
    data-expanded={expanded || !abbreviate ? "true" : undefined}
    data-measuring={measuring ? "true" : undefined}
    data-wrapped={!measuring && abbreviate && layout.fit.kind === "wrapped" ? "true" : undefined}>
    {interactive ? <button type="button" className="opaque-identifier__text" aria-expanded={expanded}
      aria-controls={contentId} aria-label={`${label}: ${value}`}
      aria-description={disclosureDescription} aria-disabled={!canToggle || undefined}
      title={disclosureDescription}
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      onClick={event => {
        const selection = window.getSelection();
        if (event.detail > 0 && selection !== null && !selection.isCollapsed && selection.containsNode(event.currentTarget, true)) return;
        if (canToggle) setExpanded(current => !current);
      }}>
      {content}
    </button> : <span className="opaque-identifier__text">{content}</span>}
    {copy !== "never" ? <span ref={actions} className="opaque-identifier__actions">
      <CopyValueButton value={value} label={label} {...(onCopied === undefined ? {} : { onCopied })} />
    </span> : null}
    <span ref={source} className="opaque-identifier__measure" aria-hidden="true" data-measure-text={value} />
    <span ref={probe} className="opaque-identifier__measure" aria-hidden="true" />
  </span>;
}
