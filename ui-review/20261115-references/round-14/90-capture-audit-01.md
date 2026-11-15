# Capture Audit — round 14

Reviewer: `reference_capture_audit` · 2026-11-15T17:04:44.306Z · MESSAGE

Delivered interim message; body recovered from the active conversation.

---

Concrete evidence defect in capture script: popover copy check reads the same job ref already written by grouped-card copy immediately above. A no-op/failed popover copy therefore still records popover.copyExact=true; dark-theme grouped copy can similarly pass from light-theme clipboard contents. Smallest fix: write a distinct sentinel to clipboard immediately before each tested copy action, then await expected value after activation. No product-side effect or unsafe runtime found; review styling stays virtual-route only.
