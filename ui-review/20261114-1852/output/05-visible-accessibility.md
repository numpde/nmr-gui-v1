# Visible accessibility review

Screenshot evidence: 2026-11-14, revision `0cd088a6`. All 12 supplied PNGs inspected individually with `view_image`; index context and the UI/UX quality skill and standard read. No source, live browser, other reviews, or web research used.

The scientific density is defensible. The most useful improvements concern keeping task context visible and making controls and states easier to perceive without interpreting faint marks or unfamiliar glyphs. Rankings below reflect likely task impact, not measured compliance severity.

## 1. Narrow layout separates the job from its outcome

**Evidence — `11-narrow-jobs.png`, entire 720 CSS-pixel viewport:** Jobs and Job details retain two tall columns, while only a sliver of the next pane is visible. A horizontal scrollbar sits below independently scrolling columns. The compact input JSON wraps keys and values repeatedly within Job details; Attempts and Results are outside the visible working area. Wide screenshots `02`–`05` establish that these are neighboring parts of the same job task.

**Likely consequence:** A user inspecting whether a job succeeded must pan between related information while retaining the job identity and position. This is especially demanding with magnification or limited working memory. The screenshot proves spatial separation; it does not prove an unreachable result or a zoom failure.

**Smallest direction:** At narrow widths, offer a focused selected-job view with clearly named access to details, attempts, and results, retaining the selected job identity. Preserve dense comparison at wider widths. **Confidence: high** in the visible separation; interaction costs require testing.

## 2. Persistent toolbar obscures list content

**Evidence — `11-narrow-jobs.png`, bottom-left:** The five-button toolbar overlays the start of the “Magnet SDK 0.6.18 localhost…” card title. `02-jobs-and-uploads.png` similarly shows it over an upload title. The toolbar has its own white button backgrounds, so the covered text is visually interrupted.

**Likely consequence:** Users reading enlarged text or locating a record near the pane edge can lose part of its identifying label. Whether scrolling can expose every covered item remains untested.

**Smallest direction:** Reserve a toolbar region outside list content, or reserve sufficient scroll space so no row must sit beneath it. Keep its controls together. **Confidence: high** in overlap; no claim about pointer interception.

## 3. Important list states require interpreting small symbols

**Evidence — `02`–`05` and `11`, Jobs cards:** A small outlined triangle or pair of vertical strokes appears at each card’s upper-right, without a nearby word. The selected job’s detail panel explicitly says “State ▷ Open”; the Attempts card explicitly says “✓ Succeeded.” In `01`, the otherwise empty Providers pane contains only “?”; `03`–`04` use the same unexplained mark in Upload details. Bottom-left toolbar controls also rely on icons, including braces and an arrow/bar symbol.

**Likely consequence:** Users unfamiliar with these conventions, or unable to resolve small glyph differences easily, must open records or seek help to interpret state and navigation. The “?” gives no visible distinction between absence, missing selection, or unknown information.

**Smallest direction:** Reuse short state words on job cards; replace bare question marks with a specific visible state description. Give unfamiliar toolbar actions a discoverable textual explanation, ideally visible when space permits. **Confidence: high** that visible explanations are absent; tooltips and accessible names are unknown.

## 4. Selection and inclusion cues deserve stronger perceptual distinction

**Evidence — `12-analyses-and-providers.png`, Providers:** “Use this provider” is checked for NMRPeak, but the check and box are pale gray beside much stronger text. Empty provider/upload boxes are also faint. Across `01`–`05`, selected cards largely retain the same fill as peers and gain a fine violet outline. In contrast, the selected molecule in `08` and `10` has a clearly stronger outline.

**Likely consequence:** A user with reduced contrast sensitivity may miss which provider is included or which card owns the details. The selected card cue is not purely color-based—it also adds an outline—but it is visually restrained.

**Smallest direction:** Strengthen the included checkbox mark and selected-card boundary; consider a compact non-color selection cue where identifying the active object is consequential. Preserve category colors. **Confidence: moderate:** perceived weakness is visible; disabled semantics and computed contrast are unverified.

## Strengths and verification limits

`06`–`07` use clear headings, readable monospaced data, and an explicit underlined download action. `09` presents readable dialog text against a distinct white surface. `08` retains candidate numbers, textual SMILES, a strong selected boundary, and atom letters/charges alongside color; molecular identity is not conveyed by hue alone. Dark view `10` keeps the molecular drawing on a light panel and candidate text readable.

This is a perceptual review, not a conformance assessment. Image `08` is a high-density element crop; raster sizes cannot establish CSS target sizes. Validate the specific concerns with keyboard traversal and focus visibility, DOM names/state exposure, screen-reader relationships and announcements, magnification/reflow, actual hit regions, and computed contrast in both themes. Screenshots establish none of those behaviors or numerical WCAG failures.
