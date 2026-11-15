# Responsive Stability — round 14

Reviewer: `reference_responsive_panel` · 2026-11-15T17:03:15.824Z · FINAL_ANSWER

Verbatim final response recovered from the session transcript.

---

Criterion 5, round 14:

| Concept | Score | Concrete evidence |
|---|---:|---|
| Current | **10** | Narrow cards stack Analysis cleanly; reference copy and status stay contained. At 200%, all controls remain reachable. |
| Grouped with title | **10** | Same stable narrow/enlarged behavior. Expanded long reference wraps into two lines, keeps its copy control beside the first line, and moves Analysis/the following card downward without overlap. |
| Copy icon | **10** | Narrow and 200% captures stack copy beneath status in the right rail. The first title retains the baseline’s visible text at 200%; controls remain contained and Analysis follows below. |
| Reference popover | **10** | Same stable right rail behavior. Open detail wraps the complete reference into three lines with copy reachable at the upper right; opening preserves underlying card positions. |

**Recommendation: Reference popover**, narrowly on responsive stability: it exposes long content without moving the card below. Grouped expansion also behaves well; its expected downward movement does not merit a deduction.

**Smallest worthwhile correction:** none identified within this criterion from the supplied renders. The narrow icon variants rewrap the second title earlier than baseline (“NMRPeak SDK” / “qualification CHF”), but retain the whole title within two lines. This is a reasonable accommodation for persistent controls, not a material regression.

Confidence is high for the captured normal, narrow, 200%, and normal open states in both themes. The manifest records no overflow in all four variants and successful popover copying, Escape dismissal and focus restoration. Open popover at narrow/200% is unshown; that limits evidence, independently of the design scores.

My earlier round-09 deduction concerned the shared title clamp. Given the clarified established heading contract, that is outside this reference change’s correction scope; these scores do not imply a visual improvement to the unchanged baseline.
