# reference implementation design

Received: 2026-11-15T17:43:53.954Z

Use a mandatory declaration at existing card/header boundaries:

```ts
reference: CardReference | null
```

`null` explicitly covers identifier headings and unassigned references. Require it through `InteractiveCard`, `JobMembershipCard`, `DetailSummary`, and `JobDetailsCards`.

Replace the obsolete row-order helper with a generic helper inspecting every `.detail-card`, independent of page: reference trigger belongs in its own header accessories; no legacy own-reference row; no interactive controls inside anchors.

Add a repository-wide AST guard using existing `allFiles` precedent: direct card owners must use the shared header/summary boundary; explicit reference declarations cannot be omitted. Include a failing synthetic future-page fixture to prove coverage has no page whitelist.

A missing domain reference cannot be discovered from DOM alone. Mandatory declarations catch omission; fixtures and review establish that `null` is truthful.
