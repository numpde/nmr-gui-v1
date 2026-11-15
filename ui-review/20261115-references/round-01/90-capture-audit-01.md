# Capture Audit — round 01

Reviewer: `reference_capture_audit` · 2026-11-15T16:13:38.830Z · MESSAGE

Delivered interim message; body recovered from the active conversation.

---

Concrete rendering defects found: fixture has no .column-workspace-root / .column-workspace / .column-workspace__content ancestors, so production scoped shadow and activation overlay rules do not apply (activation button remains a normal browser button, root CSS vars absent). Also hand-composes job cards instead of ColumnJobCard: plain strong omits CompactCardHeading two-line clamp and StatusIcon lacks column-job-card__status muted size styling. Recommend use actual ColumnJobCard fixture and proper workspace ancestor classes before scoring. Make references default still uses UI_REVIEW_DIRECTORY=ui-review/welcome and UI_REVIEW_NAME=welcome, so bare make ui-review/references overwrites existing welcome PNG/JSON. Existing welcome command otherwise remains equivalent; container isolation unchanged.
