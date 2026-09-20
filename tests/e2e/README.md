Browser layout contracts
========================

Use `assertStableLayout` from `layout-stability.mjs` for state transitions that
should leave visible content in place. It runs in the existing `make tests/browser`
lane. Description saving exercises Chromium and Firefox at two column widths;
card-action arming uses the same check in its existing Chromium interaction test.

Mount the real view that composes the controls, not just the button or a copy of
its markup. Declare named Playwright locators for the field or control, action
row, containing surface, and following content. Missing, ambiguous, hidden, and
zero-size anchors fail rather than silently reducing coverage. Failures identify
the scenario and anchor and include the old and new bounds.

The transition callback must expose the state being checked. Hold preparation
and in-flight states separately: comparing only idle and completion can miss a
row that appears briefly and disappears. Keep text and viewport unchanged during
each comparison; changing either can legitimately reflow content.

This checks visual position and size, including transforms. Do not use it to
forbid deliberate press feedback, disclosure expansion, growing input, or recovery
explanations. Test those behaviors with their own expectations. It does not
observe every animation frame or claim coverage of unexercised screens.

Keep scenario policy beside its test. Add shared machinery only for repeated
measurement work; no production annotations or registry of layout exceptions
are required. When extending coverage, verify that restoring the reported defect
actually makes the corresponding test fail.
