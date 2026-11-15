# reference implementation design

Received: 2026-11-15T18:30:20.778Z

No timestamps are retained in my context. The following are the exact substantive interim messages I sent, in order.

**Initial primitive proposal**

> Concrete primitive shape: ReferencePopover({value,label}) directly owns BaseUI Popover.Trigger (quiet generic icon CSS); do not involve SymbolButton, whose union requires a meaningful onClick. DetailCardHeader reference?: {value,label} renders first in accessories before accessory/status and actions. InteractiveCard forwards same prop; JobMembershipCard forwards through {...card} but must explicitly pass reference in its noninteractive DetailCardHeader fallback. DetailSummary must wrap description in DetailCardHeader only when reference exists (today descriptions include editors/progressive blocks, not preexisting header). Workshop implementation is exactly app/scripts/capture-references.mjs lines35–42 with Popup.Title + OpaqueIdentifier abbreviate={false}; CSS lines82–87 supplies approved popup.

**Portal interaction audit**

> Important integration hazard: BaseUI portal content still bubbles React click events through InteractiveCard. Its targetBlocksCardActivation only catches button/a/input/...; clicking full reference text inside popup could activate parent card. Add onClick={event=>event.stopPropagation()} on ReferencePopover.Popup (and onPointerDown similarly if parent press feedback must not appear), or mark popup data-card-actions so closest existing guard catches all descendant pointer/click targets. data-card-actions is already the supported nonactivation boundary and avoids custom handlers; place it on popup.

**Jobs and broader adoption proposal**

> Jobs slice exact: ColumnJobCard pass reference only when content.reference.kind==='present'; remove present ReferenceFact, keep missing Operation reference state visible (no fake hash for missing). PersistedJobDetails -> JobDetailsCards -> DetailSummary forwards job reference; JobSummaryFacts drops own ReferenceFact. Broader: descriptionless Upload/Project fallback headings already display their identifier; preserve these and avoid redundant reference button there. Credential principal heading must stay, own credentialId moves to ref prop (delete now-empty DetailFacts). Analyses ownref in ColumnWorkspace also moves to header; retain Jobs Analysis and Results Provider relationship facts.

**Result navigation proposal**

> ResultDetails smallest safe adaptation: keep existing summary anchor unchanged structurally; replace its sibling .result-details__reference-fact dl with sibling ReferencePopover wrapper aligned grid-column:1/grid-row:1, justify-self:end,z-index:1; reserve 2rem inline-end on summary anchor's DetailCardHeader. Delete obsolete reference row and reduce overlay subgrid from 3 to 2 rows (heading/context). Shared primitive stays outside anchor and current broad link hit area survives. Detail mode has no anchor, so ResultSchemaIdentity can use DetailCardHeader reference normally; remove ResultReferenceFactRow helper once both legacy uses gone. A full stretched-link rewrite is unnecessary for this slice.

**Generic enforcement proposal after the follow-up assignment**

> Generic guarantee needs a mandatory semantic declaration; DOM helper cannot discover a resource ref that caller omitted. Small proposal: make `reference: CardReference | null` REQUIRED on DetailCardHeader, InteractiveCard, JobMembershipCard, DetailSummary/JobDetailsCards (null explicitly means heading identity or no assigned ownref). Source check recursively scans ALL src TSX (same allFiles/TypeScript AST precedent as workspace-action-buttons.test.ts) requiring each direct DetailCard owner either render DetailCardHeader or forward through shared summary/header; no page paths. Shared DOM helper checks every `.detail-card`: each declared header reference has exactly one own trigger in header accessories, no legacy own Reference dd, no button inside anchor; test negative omitted reference prop at type/build or AST level. This catches forgotten integration at shared card constructors; it cannot prove null truthfully reflects domain data, which remains review/fixture responsibility. Avoid ID-string heuristics.
