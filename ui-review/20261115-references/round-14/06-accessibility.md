# Accessibility — round 14

Reviewer: `reference_access_panel` · 2026-11-15T17:03:48.094Z · FINAL_ANSWER

Verbatim final response recovered from the session transcript.

---

Criterion 6, round 14: **recommend Reference popover; all four score 10 within accessibility.** I found no worthwhile accessibility correction in the inspected evidence.

| Concept | Score | Concrete evidence |
|---|---:|---|
| Current | **10** | Clear 16px reference and contrasting copy glyphs in native light/dark crops. Disclosure and copy targets measure 24px high normally, 48px at 200%. |
| Grouped with title | **10** | Readable 14px mono reference in both themes, clear dotted disclosure cue, complete wrapped expansion, visible purple focus outline. Its previously undersized disclosure now measures 24px high, including narrow captures. |
| Copy icon | **10** | Persistent, distinguishable copy glyph with accessible “Copy Job reference” name and native button input support. Targets remain 24×24px normally and 48×48px enlarged; narrow stacking preserves access. Lack of displayed identity belongs to criterion 2, not an accessibility deduction here. |
| Reference popover | **10** | Legible hash glyph, native button labeled “Show job reference,” named popover, readable unabbreviated mono value and separate copy control. Open-state crops show a conspicuous copy focus ring in both themes. Escape closes and focus returns to the trigger in recorded tests. |

The popover provides the full reference as readable content with an accessible heading while supporting the requested icon presentation. There is no accessibility reason in this evidence to retain a visible reference row.

**Confidence limits:** real screen-reader speech and physical touch use remain unobserved. The manifest records normal-size popover copying/Escape/focus restoration; its enlarged and narrow screenshots show the closed trigger rather than the open popup. These are evidence limits, not observed defects or score penalties.
