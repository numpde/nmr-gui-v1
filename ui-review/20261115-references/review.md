# Card reference presentation — 2026-11-15

Recommended prototype: **Reference popover**. A quiet hash button near the heading opens the full entity reference with a separate copy control. The reference does not occupy a permanent card row. This implements the user's suggestion as a review concept, not a workspace change.

[Gallery](index.html) · [All 48 comments](comments.md) · [Panel brief](panel-brief.md) · [Current capture](round-15/capture.json)

## Eight independent criteria

Reviewers used GPT-6.1 Sol at medium effort. Each received one criterion, the screenshots and an anchored rubric; requested score thresholds and other reviewers' conclusions were not supplied. Scores assess the assigned design aspect. Evidence gaps are reported separately. The user remains the final judge of appearance.

| Criterion | Current | Grouped with title | Copy icon | Reference popover |
| --- | ---: | ---: | ---: | ---: |
| Scan hierarchy | 8 | 9 | 10 | 10 |
| Identity work | 9 | 10 | 6 | 10 |
| Action clarity | 8 | 10 | 9 | 10 |
| Density and alignment | 9 | 9 | 9.5 | 9.5 |
| Responsive stability | 10 | 10 | 10 | 10 |
| Accessibility | 10 | 10 | 10 | 10 |
| Product consistency | 9 | 9.5 | 8 | 10 |
| Visual finish | 9 | 9 | 10 | 10 |

The recommended concept reaches at least 9.5 in every criterion. These are scoped model critiques, not measured human usability scores. The identity/action reviewers assessed the icon concept in round 13; the narrow icon arrangement was refined in round 14. Round 15 fixes the independent-copy evidence and removes retired fixture branches. All closed-layout and native-size concept images, and both open-popover detail crops, match round 14 byte for byte. One dark open overview differs; no layout or styling change was made between those rounds. The visual-finish reviewer inspected round 15.


## Latest response per criterion

- [Scan Hierarchy](round-14/01-scan-hierarchy.md)
- [Identity Work](round-13/02-identity-work.md)
- [Action Clarity](round-13/03-action-clarity.md)
- [Density And Alignment](round-14/04-density-and-alignment.md)
- [Responsive Stability](round-14/05-responsive-stability.md)
- [Accessibility](round-14/06-accessibility.md)
- [Product Consistency](round-14/07-product-consistency.md)
- [Visual Finish](round-15/08-visual-finish.md)

## What the critics concluded

1. **Scan hierarchy:** removing the ID row gives a direct title → Analysis path. A narrow vertical utility rail fixes the extra title truncation introduced by side-by-side heading controls. The established two-line title policy is unchanged.
2. **Identity work:** copy-only provides no way to inspect an ID before copying. The popover makes the complete ID available on request, with a stable heading control and a copy button beside the displayed value. An opening step is a reasonable tradeoff for keeping technical identity out of routine browsing.
3. **Action clarity:** the hash reveals identity; the familiar copy glyph copies displayed content. Copy-only beside a description can look like “copy description.” No additional chevron or visible card caption is needed.
4. **Density/alignment:** icon concepts remove a complete metadata row. Narrow/200% stacking keeps a tidy utility rail. The remaining 9.5 finding concerns the existing Analysis copy button following shorter text rather than aligning to the outside rail. Changing unrelated Analysis layout was rejected for this slice.
5. **Responsive stability:** closed controls remain contained in normal, narrow and 200% text captures. Opening the popover does not move the underlying cards. Existing title clipping is shared baseline behavior, not a new reference defect.
6. **Accessibility:** persistent native buttons, explicit accessible names, a named readable popover, full-value access and separate copying remain available. Reference disclosure targets in the grouped alternative were corrected from approximately 21px to 24px; icon/copy targets are 24px normally and 48px at 200%.
7. **Product consistency:** use one rule: the heading identifies the card for browsing, and the reference button exposes that card entity's technical ID. Upload, Result, Provider and Credential ID can use that rule. Preserve principal headings and identifier headings used when no description exists; related values such as Analysis remain ordinary facts. This generalization is inferred from current source, not demonstrated as cross-product adoption.
8. **Visual finish:** the hash is restrained and compatible with existing outline symbols. The minimally bordered popup, title, monospace value and copy control share a coherent vocabulary. The grouped alternative's persistent dotted rule was judged scratchy, particularly in dark mode.

## Exploration and corrections

- Rounds 01–08 explored muted color, smaller type, intermediate type sizes, compact widths and bundled monospace. Shrinking improved hierarchy while reducing reading comfort; compacting hid more matching characters. None established a sufficiently strong overall solution.
- The initial three lenses overlapped on matching costs. Their scopes were corrected. An inconsistent rescaling of an unchanged compact design from 9 to 8.5 was identified and withdrawn. Those early scores are not presented as the expanded panel's rubric.
- Round 09 broadened the exploration to an identity eyebrow, grouping, capsule and right-aligned utility line. Seven independent criteria replaced the earlier three; visual finish was then added as an eighth, separate from functional criteria.
- Rounds 10–11 corrected header reference width, status association, disclosure target size and interaction cues. Grouping showed promise. A capsule added visual weight; an eyebrow promoted technical identity; the utility line weakened left-edge consistency.
- The user suggested an icon near the heading. Rounds 12–13 compared direct copying with a full-reference popover. Round 12 exposed a real prototype layering error; it was fixed before claiming success.
- Round 14 stacked reference/status utilities in narrow containers to preserve title width and added native-size concept/open-state crops.
- An independent source auditor found that copy assertions could inherit an already-correct clipboard value. Round 15 writes distinct theme/operation sentinels before each copy and waits for the expected complete ID. This closes the false-positive path. The auditor found no remaining actionable source defect.

Do not use these discarded captures as acceptance evidence: round 01 omitted workspace ancestry; rounds 03–04 allowed offscreen identifiers to retain stale measurements after resizing; round 06 failed to load the bundled font; round 12 has the layering failure. They remain numbered intermediate records. The later captures corrected those causes rather than changing product behavior to satisfy the renderer.

## Render and interaction evidence

The maintained capture lane uses Vite, actual production primitives, synthetic Jobs and an isolated pinned headless Chromium. Styling and virtual routes exist only in the capture script; no application source component or workspace stylesheet changed. No shared browser profile, visible browser window or live API is used.

The preview explicitly selects Liberation Sans for the UI so the pinned Linux renderer has real regular/bold faces; the reference font is the application's bundled NMR Mono. It demonstrates the rendered component/layout concepts in that environment, not pixel identity with every desktop font stack. The manifest records source hashes and font loading. Round-15 hashes match committed source `030a2c2e`.

Recorded in both themes:

- Closed cards at normal, narrow and 200% text sizes, with no measured overflow.
- Full-width grouped-reference expansion/collapse via keyboard.
- Exact full-reference copying after a distinct clipboard sentinel for each operation/theme.
- Popover pointer copying, Escape dismissal and focus restoration.
- Readable native-size concept crops and explicit open-popover screenshots.

Open popover at narrow/200%, physical touch use, screen-reader speech, human first-use discovery, cross-product adoption and actual selection changes are not established by these captures. The fixture's selection callback is deliberately inert. These limits do not negate the observed prototype behavior.

The popup uses the installed Base UI Popover composition documented in the [official component reference](https://base-ui.com/react/components/popover); no new dependency or custom focus manager was added.

## Reproduce

```sh
make ui-review/references DOCKER_CONTEXT=nmr-app \
  UI_REVIEW_DIRECTORY=ui-review/20261115-references UI_REVIEW_NAME=round-17
```

The current script captures production card owners using the shared reference control. Earlier PNGs are historical observations, not a claim that the latest script reproduces retired prototypes.

## Commits and checks

- `ce3751c4`: isolated reference-capture lane, safe distinct defaults, output-identity inventory and usage.
- `030a2c2e`: layout/icon prototypes, Base UI popover, narrow utility rail, native-size/open-state captures and independent clipboard assertions.
- The focused repo-check endpoint passed 62 repository-shape checks and 94 Python checks. The aggregate lane separately stopped at the unchanged signed-lifecycle cleanup preflight; that aggregate run is not claimed green or diagnosed here.
- Round 15 rendered successfully and all recorded interaction assertions passed. Source and output-default audits closed their actionable findings. `git diff --check` passed.

The round-15 concepts were review artifacts. Round 17 implements the selected header reference popover in the shared production card components; deployment is outside this slice.

## Record layout

- `round-NN/`: images, capture manifest, all comments assessing that round, and a local `index.md` linking them.
- `round-00/`: the original supplied image and the first three critiques.
- `comments.md`: chronological index of 56 recorded responses: the original 48 comments plus eight implementation-stage responses. The implementation archive also reproduces substantive interim feedback verbatim in its last two responses.
- `comment-inventory.json`: machine-readable comment inventory, without private transcript paths or session IDs.
- `index.html`: current visual comparison, links to all comments, and shortcuts to the latest response for each criterion.
- `review.md`: decisions, score matrix, iteration history and evidence limits.
- `panel-brief.md`: shared task, rubric and independent review criteria.

The previous output folder contained only the latest eight responses. It has been replaced by exact comments alongside their assessed images. Earlier negative critiques, withdrawn findings, score corrections, and source audits are preserved. Audit comments describe the capture tooling under review during that round; they are not presented as visual assessments of its pictures.

Round 16 verified the earlier nested output layout. The capture tool now writes directly to `<UI_REVIEW_DIRECTORY>/<UI_REVIEW_NAME>/`, matching the round folders above. This organization change does not alter the selected visual concept.

## Round 17 — shared implementation

Identity is declared once on `DetailCard` as a required `reference` object or explicit null. Its header renders one shared `ReferencePopover`; wrappers forward the declaration. Result summary navigation and reference inspection are sibling controls, preserving the native link. Null means no assigned own identity, including command/input cards; related references remain ordinary metadata.

Successful clipboard completion closes the popup through Base UI's actions ref and returns focus to its trigger. Pending or failed writes leave it open. Copy callbacks are invalidated when their value changes or the button unmounts, so a stale completion cannot dismiss another entity's popup. No second open state or focus manager was added.

Generic rendered-card checks exercise every declared card in workspace, upload details and result viewer. A source-wide ownership check scans all TSX files, including unknown future pages, for explicit declarations, shared headers and raw card markup bypasses. The source check cannot infer whether a caller's null truthfully represents domain data; current owner fixtures check their actual references as well.

Round 17 records production source hashes, both themes, normal/narrow/200% layouts, full clipboard equality, automatic close/focus return, Escape/outside dismissal, reference inspection without selection and native result navigation. It does not establish screen-reader speech, physical touch use, or new visual-panel scores. The independent audit notes that immediate dismissal can remove the live copy-success announcement; no extra toast was introduced.

Implementation adjudication:

- Use the owning DetailCard context rather than declaring identity separately on its header. Nested cards explicitly reset the context.
- Keep the control on identifier-only fallback headings too; omitting it would violate the requested all-card rule. The fallback heading stops duplicating its copy button.
- A credential card's own reference is its credential ID. Its principal heading continues to identify the user; the principal is not substituted for the credential reference.
- Reject the proposed Result-specific utility wrapper. The shared header owns the same control on summary and detail cards, outside native links.
- The raw-ID-label test criticism was withdrawn after inspecting OpaqueIdentifier's actual code element. Preserve that correction with the original comment.

Implementation commit: `5c4c3fdf` (shared components, source ownership guard,
rendered-card contract, copy completion tests and production capture script).
The round-17 manifest names that base commit and hashes the captured sources.

Validation record:

- Focused popup/card-owner suite: 23 tests pass. Storage/navigation/composed-workspace recheck: 33 tests pass.
- Source ownership, action inventory, palette and repository shape: 86 tests pass; the maintained endpoint's 94 Python policy tests also pass.
- Chromium and Firefox identifier/metadata-alignment checks pass. The migrated production workspace layout checks pass in both engines (four tests). The earlier layout failures were fixture defects: trying to import source into the production-only route, measuring reserved heading padding as text overlap, then passing a DOMRect to an element-only measurement function. These were fixed without relaxing overlap tolerances.
- The full unit run is not green: 2,986 tests pass, but workspace-upload-draft-navigation hits its existing five-second timeout under the full run. It passes in the 33-test focused recheck. Its timeout and assertions are unchanged; no aggregate-green claim is made.
- Production headless captures pass their clipboard, focus, navigation and geometry assertions for both themes. These checks support the implemented behavior; the prototype panel scores are not reassigned to production captures.
