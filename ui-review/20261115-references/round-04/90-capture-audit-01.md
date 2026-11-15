# Capture Audit — round 04

Reviewer: `reference_capture_audit` · 2026-11-15T16:21:39.530Z · MESSAGE

Delivered interim message; body recovered from the active conversation.

---

Reaudit concrete regression: ui-review.mk UI_REVIEW_NAME now contains recursive $(if ...) but line6 freezes $(value UI_REVIEW_NAME) via :=, so exported env is literal '$(if $(filter ui-review/references _ui-review/references,$(MAKECMDGOALS)),round-01,welcome)' for BOTH bare welcome and references. Capture safe-name regex rejects it. Reproduced with minimal GNU make harness; explicit command-line UI_REVIEW_NAME=round-09 works. Need expand default before raw-value freeze or use literal defaults per target. Also combined welcome+references goals choose references defaults globally, so same output names collide if supporting multi-goal invocation.
