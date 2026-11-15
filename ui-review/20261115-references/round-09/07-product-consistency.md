# Product Consistency — round 09

Reviewer: `reference_consistency_panel` · 2026-11-15T16:45:18.912Z · FINAL_ANSWER

Verbatim final response recovered from the session transcript.

---

Criterion 7 — Product consistency only.

| Concept | Score | Assessment |
|---|---:|---|
| Current | 9 | Already follows the product’s common title → uncaptioned reference → other facts sequence. Smallest correction: tighten the title/reference association consistently across the existing card families. |
| Identity eyebrow | 8 | Consistent between both pictured Jobs, but reverses the established sequence. Credential cards already have a principal reference as their heading and credential ID below; blindly applying an eyebrow there would make the two identities’ roles less coherent. |
| Grouped with title | **9.5** | Best reusable grammar: human title, immediately associated technical identity and copy control, then descriptive facts. Both Jobs preserve this relationship in light/dark and narrow captures, including the expanded reference. |
| ID capsule | 8.5 | Repeatable across entity types, but introduces a separate framed reference treatment while the adjacent copyable Analysis value remains plain. Requires a clear product rule for which identities receive the capsule. |
| Utility line | 9 | Coherent and reusable as a first metadata row, but its right alignment separates reference placement from the left-aligned title/fact grammar used elsewhere. Smallest correction: use the same alignment for references across card types. |

Recommend **Grouped with title**. Its smallest worthwhile correction is to reuse its compact title/reference spacing for the existing reference rows, preserving the product’s meaningful cases where an identifier itself supplies the heading.

Source evidence: Uploads use description followed by `ReferenceFact`, falling back to an identifier heading when description is absent (`ColumnUploads.tsx:76–88`); Providers use label followed by reference and last hello (`ColumnWorkspace.tsx:1050–1064`); Credentials intentionally distinguish principal heading from credential ID (`ColumnCredential.tsx:158–175`); Results already use `ResultReferenceFactRow` and `ReferenceFact` (`ResultDetails.tsx:58–59,123–135`). These provide a reuse path without adding a new card architecture.

Evidence boundary: Round 09 screenshots demonstrate two Job examples, not cross-product adoption. Cross-card suitability above is an inference from current source. The November 14 analyses/providers/uploads screenshot supplies useful card context, but its visible Reference captions and ordering predate the current source and are not treated as current behavior.
