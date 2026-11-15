# Accessibility — round 02

Reviewer: `reference_accessibility` · 2026-11-15T16:16:22.031Z · FINAL_ANSWER

Verbatim final response recovered from the session transcript.

---

| Treatment | Accessibility score | Evidence |
|---|---:|---|
| Current | 9/10 | Reference is easy to read in both themes; copy control remains plainly visible. |
| Muted | 9/10 | Both themes retain clear reference/icon visibility at 16px. Muting reduces prominence without reducing character size or target size. Strongest balance for this lens. |
| Muted · 87.5% | 8.5/10 | Still legible at 14px in both screenshots; copy stays 24×24px with a 14px glyph. Longer visible text helps distinguish references, but small opaque characters demand slightly more reading effort. Acceptable, with less margin for low vision. |

No visible accessibility defect requires correction in these captures. Persistent text and controls avoid hover/touch discoverability problems.

One source detail: the fixture’s muted copy-color selector also overrides the ordinary hover/focus foreground rule. The hover background and focus outline remain, so this is not inherently a defect; any intended return to stronger foreground on interaction needs an explicit scoped override.

Missing proof, separate from defects: screenshots do not establish keyboard focus visibility on these exact tinted cards, expanded-reference behavior, touch activation, or absence of target overlap at increased text size/narrow width. Existing 24px targets are preserved in source, but those interaction checks remain necessary.

Smallest recommendation: choose **Muted at 16px** for maximum reading comfort. If stronger de-emphasis warrants 14px, preserve these exact button dimensions and confirm focus/zoom behavior; do not shrink the control or hide it until hover.
