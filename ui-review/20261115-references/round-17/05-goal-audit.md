# reference goal audit

Received: 2026-11-15T18:22:06.003Z

The copy race handling looks sound: stale completions cannot close a new entity’s popover, and failed copies leave it open.

One definite test issue remains: `reference-popover.test.tsx` uses `getByLabelText(first)` for the displayed ID, but the ID is ordinary `<code>` text with no matching accessible label. Use `getByText(first)`.

Successful copy also closes the popup immediately after setting its only “Copied” live-region status, so that confirmation may be removed before assistive technology announces it. A rendered check should also confirm focus returns to the reference trigger after copying.
