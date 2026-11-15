# Capture Audit — round 01

Reviewer: `reference_capture_audit` · 2026-11-15T16:13:57.232Z · FINAL_ANSWER

Verbatim final response recovered from the session transcript.

---

Three actionable defects:

- `capture-references.mjs:26`: Missing workspace ancestor classes omit production shadows and activation-button positioning. The captured image confirms stray native buttons at every card’s upper-left corner. Add `.column-workspace-root`, `.column-workspace`, and `.column-workspace__content` ancestry.
- `capture-references.mjs:28–32`: Hand-composed cards omit `ColumnJobCard`’s heading clamp and muted, sized status styling. Render `ColumnJobCard` with synthetic persisted jobs to preserve production presentation.
- `ui-review.mk:3–4`: Bare `make ui-review/references` writes `welcome-light.png`, `welcome-dark.png`, and `welcome-capture.json` into `ui-review/welcome`, overwriting welcome captures. Give references its own defaults.

Container isolation remains unchanged: read-only application mount/root filesystem, no external network, mapped identity, and writable output directory. Existing welcome invocation remains equivalent. No product files changed.

Caveat: the manifest records HEAD but does not fingerprint dirty component inputs or review CSS. That limits reproducibility; it does not introduce production side effects.
