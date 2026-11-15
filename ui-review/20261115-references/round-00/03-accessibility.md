# Accessibility — round 00

Reviewer: `reference_accessibility` · 2026-11-15T16:01:04.658Z · FINAL_ANSWER

Verbatim final response recovered from the session transcript.

---

Use a smaller, persistently visible reference with muted text and a quiet copy icon. Existing `.detail-card-metadata` provides a restrained precedent: `0.875rem`, `line-height: 1.5`, `--color-text-muted`. Keep it scalable in rem; avoid making identifiers tiny.

Concrete constraints:

- Scope the change to the job reference. `detail-facts.css` currently mutes labels only; shrinking all facts would also reduce Analysis text.
- Muting the reference will not mute its copy button: `.copy-value-button` explicitly sets `--color-secondary-fg`. Give the reference’s button an explicit muted resting color, then restore the existing foreground and hover background on hover/focus.
- Preserve the button’s `1.5rem × 1.5rem` target and `0.875rem` glyph. Smaller text does not require a smaller click target. Check adjacent targets after reducing row height: identifier actions use a cap-height wrapper while the button extends beyond it.
- Retain the existing visible focus outlines on both identifier disclosure and copy. Hover emphasis can supplement readable resting contrast; it cannot repair unreadable text.
- Reject hover-only references or copy controls. Touch has no dependable hover, and keyboard users need a discoverable, visible focused control. Persistent muted controls are more robust.
- Preserve full-value disclosure/copy behavior and accessible labels while keeping the clipped identifier visible. Verify at increased text size and narrow widths that the copy target remains reachable without overlap.

The palette already supplies theme-specific muted colors (`#57616a` light, `#c0c0c0` dark). Prefer those tokens to opacity, and verify contrast against the actual tinted job backgrounds in both themes.
