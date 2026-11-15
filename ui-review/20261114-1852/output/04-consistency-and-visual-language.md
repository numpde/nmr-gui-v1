# Consistency and visual language

Reviewed all 12 supplied PNGs directly, using the labels in `input/index.html` (2026-11-14, revision `0cd088a6`). Scope: consistency of visible language across views, related controls, metadata, dialogs, and themes. The workspace already has a recognizable vocabulary; the useful improvements concern recognizing the same object or action after moving between contexts.

## Findings

### 1. The same analysis identifier changes its visible form between adjacent contexts

**Priority: medium. Confidence: high in the presentation difference; medium in the recognition cost.**

**Evidence:** `02-jobs-and-uploads.png`, selected NMRPeak job in Jobs versus its Job details card: the Analysis value wraps across two lines in the list, while the detail card shows a middle-elided value. `04-jobs-filter-suggestions.png`, suggestions show full identifiers such as `mol_from_1h_13c_formula`, while matching job cards show several different elided or wrapped forms. `06-result-overview.png`, Job details exposes the full identifier again.

**Observed difference:** one analysis kind appears as an intact technical name, a broken technical name, and differently shortened strings. The repeated label and copy icon remain consistent, but the identifying text does not.

**Inferred consequence:** comparing a filter suggestion, selected job, and its details requires reconstructing a long identifier rather than recognizing one stable name. This matters especially because the visible analysis kinds share long prefixes.

**Smallest useful direction:** establish one recognizable compact display name for an analysis kind across suggestions, job cards, and detail summaries. Keep the exact identifier available as metadata. If identifiers must remain primary, preserve the distinguishing portion consistently and let the detail view reveal the complete value.

### 2. Equivalent download intentions have substantially different affordances

**Priority: low. Confidence: high in the difference; medium in its practical impact.**

**Evidence:** `02-jobs-and-uploads.png` and `12-analyses-and-providers.png`, beneath Upload details: a small outlined download icon sits beside the red delete control. `07-result-json.png`, beneath Result content: “Download result bytes” is an underlined text action inside a full-width outlined strip. `10-result-dark.png` preserves that strip in dark theme.

**Observed difference:** retrieving an upload is represented by an unlabeled glyph; retrieving a result is represented by a prominent textual action. The different objects justify different placement, but do not explain the switch in discoverability and visual weight.

**Inferred consequence:** someone who learns one download presentation may overlook the other or have to interpret its icon again. This is a recognition issue, not evidence that either download fails.

**Smallest useful direction:** give both a visible download label and a related control treatment, while retaining their object-specific wording and placement. Do not require identical widths.

### 3. About opens a surface whose visible identity is onboarding

**Priority: low. Confidence: high in the wording mismatch; medium in the expectation cost.**

**Evidence:** `09-about-dialog.png`, central dialog; the supplied index describes it as opened from About. Its heading is “Welcome,” its body introduces getting started, and its sole button says “Continue.”

**Observed difference:** the entry point promises information about the app, while the surface identifies itself as a welcome step and labels its exit as progression.

**Inferred consequence:** returning users may wonder whether they have entered setup or must continue another workflow. The screenshot does not establish what Continue actually does.

**Smallest useful direction:** when this surface serves About, give it an About heading and an exit label that describes dismissal. Reusing the introductory explanation and documentation links is reasonable.

## Strengths and limits

Pane headings, information icons, refresh controls, bold card titles, muted metadata labels, and copy glyphs form a stable workspace language across `01`–`05`, `11`, and `12`. Result metadata retains its light-blue identity between the workspace and standalone viewer (`05`, `06`); job context retains cyan. The molecule browser appropriately introduces scientific notation and structural drawing rather than forcing them into generic metadata rows (`08`). Its numbered candidates, color families, and selected outline remain recognizable in dark theme (`10`); the light drawing surface can reasonably preserve chemical diagram legibility.

These are screenshot findings, not assertions about interaction behavior, accessible semantics, WCAG compliance, or theme persistence. No source, browser, or other reviews were inspected. Capture `08` is a high-density element image and `11` a narrow viewport; their raster dimensions were not treated as CSS sizes. Only the result region is supplied in dark theme, so whole-workspace theme consistency remains unassessed.
