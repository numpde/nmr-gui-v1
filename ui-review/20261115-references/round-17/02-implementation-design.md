# reference implementation design

Received: 2026-11-15T17:32:20.827Z

Recommended minimal integration:

- Add `ReferencePopover({ value, label })` using the workshop’s BaseUI trigger, title, and full `OpaqueIdentifier`.
- Add optional `reference` to `DetailCardHeader`; forward through `InteractiveCard`, `JobMembershipCard`, `DetailSummary`, and `JobDetailsCards`.
- Render reference before status/accessory and actions.
- Use generic quiet icon CSS shared with `CopyValueButton`; use BaseUI’s native trigger without `SymbolButton` or synthetic handlers.
- Mark popup `data-card-actions`: portal clicks otherwise bubble through React and can activate `InteractiveCard`.

For Jobs, move present references into headings while retaining the missing-operation message. Remove own-reference rows from `ColumnJobCard` and `JobSummaryFacts`; retain Analysis facts.

For Results, preserve the existing summary anchor. Replace its sibling reference fact with a sibling `ReferencePopover` aligned to the heading row, reserving heading space for it. This preserves broad navigation and avoids nested controls. Remove the obsolete reference row, helper, and three-row grid arrangement. Detail mode can use `DetailCardHeader.reference` directly.

Preserve principal and identifier fallback headings. Move credential ID, provider, analysis, and description-bearing Upload/Project own references into heading controls; retain related Provider/Analysis facts. Delete fact containers that become empty.

No files changed or tests run.
