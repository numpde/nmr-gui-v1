# reference goal audit

Received: 2026-11-15T18:30:40.745Z

Timestamps are unavailable in the retained context. These are the exact substantive critique messages I sent, grouped by audit round.

### Round 1 — Initial component review

> Read-only review: three concrete boundaries.
>
> 1) Result links: `ResultDetails` wraps its entire summary in an `<a>` when `href` is set (`app/src/features/result-details/ResultDetails.tsx`, summary branch). Putting the new hash/copy buttons in that header would create interactive descendants inside an anchor. Keep the linked-card activation target separate from the reference utility (e.g. make the link cover noninteractive summary content or move link activation to a single nonoverlapping heading/control). The popover belongs alongside the Result header; its ID should be `reference` (`AnalysisResultRef`), distinct from the schema-ID heading/copy control. Preserve Analysis as a fact, not title.
>
> 2) InteractiveCard propagation: current card click gating already excludes `button`/`a` via `targetBlocksCardActivation`, so a real button should not select the card on click; still ensure popover trigger click is not mistaken for card activation, and test the existing card’s pointer/keyboard activation semantics aren’t regressed. Avoid adding another click-suppression layer unless observed necessary. Base UI should own outside-click, Escape, and focus return; test trigger→open→Escape restores focus, outside closes, and trigger does not activate/select card.
>
> 3) Stale open ID: cards are keyed by entity ref in the current result mapping, but reusable detail/card components can receive a changed `reference` without remount. If open-state is local, close/reset when the entity reference changes (or key the popover by ref); otherwise a popover can remain open through data replacement and expose/copy the new entity under an old trigger interaction. Essential regression: rerender same component with a different ref while open; require closed or coherent new ID, and ensure copy uses displayed current ref.
>
> Identity rule: button must expose the card’s entity ID. In current job cards, heading is description/fallback and job ref is a fact; upload is filename/“New Upload” with no stable persisted entity ID in draft state. Do not substitute `principalRef` (actor identity) or `credentialId` (signing credential/access context), and do not surface either as the card ID. Preserve meaningful principal/identifier headings wherever they actually identify the card; copy existing ordinary Analysis facts unchanged. For workspace jobs/results, result refs are entity IDs; `providerRef` is a related fact/style source.
>
> Smallest proof: one focused component test for open/current ref/copy and trigger nonactivation; reuse the existing isolated reference browser lane for real Base UI pointer + keyboard Escape/focus return + outside click, at normal/narrow/200% closed layout. Existing round-15 capture reports much of this proof, but it doesn’t establish production source interaction or actual selection; check/update that lane against the implementation. No broader validation recommendation.

### Round 2 — Integrated diff review

> Integrated read-only audit: overall boundary is coherent; I found no critical architectural defect. Required `DetailCard reference: CardReference | null` + context ownership correctly makes identity explicit, with per-card context preventing nested identity bleed. `ReferencePopover` keys the Base UI root by `value`, so the open-on-old-ID case is handled. Result’s link is now a sibling of the reference trigger in the shared header, while schema ID remains title and provider/Analysis remain facts. The portaled popup declares `data-card-actions`, which is important: React portal clicks still bubble through InteractiveCard’s React ancestry, and the marker lets its activation guard reject them.
>
> Concrete outstanding issue: several maintained tests still assert the removed inline-reference UI, so current tests will fail or misrepresent the new contract. Examples: `tests/unit/normative/column-upload-details.test.tsx` still expects a `definition` named `Reference`; `column-workspace.test.tsx` still clicks `Copy Project reference` and expects a result fact row / `Copy Result reference`; `result-viewer.test.tsx` still expects `Reference` in term rows; `column-credential.test.tsx` still expects `Copy credential ID` permanently visible. Migrate these to Show-then-Copy through the popover and assert no legacy Reference row; targeted grep also found old DOM assumptions in `tests/e2e/identifier-alignment.test.mjs` and `tests/e2e/column-workspace-layout.test.mjs` (both query `dd[aria-label="Reference"]`). This is the main integration risk before calling the slice complete.
>
> One low-severity boundary note: runtime `cardReferenceControlViolations` only runs on the workspace, upload-details, result-viewer renders plus synthetic DOM fixtures; source-wide AST ownership covers currently named components, but a future component could create raw `.detail-card` markup and bypass AST enforcement. If raw markup is in scope, the runtime helper needs a broader maintained page render/DOM registry; otherwise the required props and source check are a reasonable guard for supported card owners. No change required if all cards must go through those wrappers.

### Round 3 — Copy close-on-success review

> Async audit: the token invalidation logic is sound for value changes and unmounts. A pending copy of A cannot invoke `onCopied` after the keyed Root switches to B; failed writes return without closing; latest-attempt handling suppresses superseded outcomes. Base UI’s `Popover.Popup.finalFocus` defaults to trigger or previously focused element, so `actionsRef.close()` appears to preserve its native focus restoration rather than introducing a custom focus manager.
>
> One definite misleading/failing assertion remains in `tests/unit/normative/reference-popover.test.tsx`: `within(popup).getByLabelText(first)` (also second) does not match the rendered OpaqueIdentifier. With `abbreviate={false}`, its value is ordinary `<code>` text, while the interactive copy button is named `Copy Job reference`; nothing has an accessible label exactly equal to the raw ID. Use `getByText(first)` or inspect the `<code>` node. This affects the first and entity-change tests.
>
> Accessibility consideration: successful copy calls `setCopyStatus('copied')` and immediately closes/unmounts the popup in the same async continuation, so the only success feedback (`CopyValueButton`’s aria-live span) is removed at once; likely it never gets announced. If the requirement only specifies closing, this is a UX caveat; if success confirmation is intended, expose feedback in a surviving region/trigger or confirm with a screen-reader/browser lane. Also add/retain one rendered check that focus is on the reference trigger after async successful copy. No copy race defect found.

### Round 4 — Final audit

> Final audit: no additional blocker found beyond the known stale e2e fixtures. Correction accepted: `OpaqueIdentifier`’s `<code aria-label={value}>` makes `getByLabelText(rawID)` valid, and the latest async tests exercise the meaningful cases: success stays open while pending then closes, failure stays open, and a stale completion after value/root replacement cannot close the new entity popup. The production headless check for focus restoration covers the relevant focus path.
>
> The source guard now catches raw static class tokens in JSX attributes, including template literal segments, and checks aliases/namespaces plus explicit null/reference/header ownership across TSX source. Its unavoidable limit is computed class names hidden behind constants/functions, but I don’t see current code using that escape hatch or a practical blocker to this scoped guard. Minor test-quality note only: the `fireEvent.click` on the noninteractive code ID in the first popover test has no effect; it can be removed, but does not invalidate the subsequent copy assertion.
