# Readability and scanning review

Reviewed the pixels of all 12 supplied PNGs, using the UI/UX Quality skill. The index identifies the capture as 2026-11-14, revision `0cd088a6`. This review covers presentation only: no source, browser behavior, clipboard, selection, keyboard, or accessibility semantics were inspected. Screenshot 08 is an element crop; its apparent scale is not evidence of the application's font size or layout dimensions.

The interface is generally readable and appropriately information-rich for scientific work. The largest improvement is to make technical strings readable according to their role: structured input needs structure, analysis names need their distinguishing terms, and identifiers need a deliberate compact/full presentation.

## Findings

**1. Job input is difficult to inspect because dense JSON wraps inside keys and values. Priority: high.**

- **Evidence:** `02-jobs-and-uploads.png`, `03-job-details-attempts-results.png`, `04-jobs-filter-suggestions.png`, and `11-narrow-jobs.png`: the cyan block below the Job details card presents an unindented JSON stream. Lines break `spectra` into `spe` / `ctra`, and `shift_lo` into `shif` / `t_lo`. The schema identifier also spans several lines. In `06-result-overview.png`, the wider equivalent is still a compact stream, just spread over fewer long lines.
- **Consequence:** Checking formula, nucleus, peak shifts, integrals, and multiplicities requires mentally reconstructing the structure. Similar keys and adjacent numeric values are harder to associate correctly. This particularly undermines the useful side-by-side job context.
- **Minimal direction:** Preserve the full input, but render it with indentation and deliberate line boundaries, as the existing formatted result JSON does. Keep keys intact where possible; consider a compact scientific input summary above the raw representation if routine peak inspection is an intended task.
- **Confidence/limit:** High confidence in the visible reading burden. These captures do not establish whether another input view is available.

**2. Analysis references are shortened or wrapped inconsistently, obscuring differences between analysis kinds. Priority: medium.**

- **Evidence:** `01-workspace-overview.png` and `12-analyses-and-providers.png`, Analysis cards: references include `mol_fr..._3c_formula` and `mol_fro...m_formula`. `02-jobs-and-uploads.png` and `11-narrow-jobs.png`, selected CHF job: `mol_from_1h_13c_formula` breaks after `for`, leaving `mula` alone. The corresponding Job details row instead shows `mol_from..._formula`. `04-jobs-filter-suggestions.png` demonstrates that complete analysis references are legible in the suggestion list.
- **Consequence:** Comparing analysis types across cards and details requires matching different fragments of the same name. The middle contains scientifically useful distinctions such as nuclei and input type; it is not merely disposable identifier noise.
- **Minimal direction:** Give analysis names a consistent presentation that preserves those distinctions. Wrap at meaningful separators, or pair a short readable analysis label with the technical reference. Retain technical references and their copy affordances.
- **Confidence/limit:** High confidence in the inconsistent presentation; no claim that truncation loses underlying data or prevents copying.

**3. Expanded result metadata still abbreviates verification strings despite substantial available space. Priority: medium.**

- **Evidence:** `06-result-overview.png`, top expanded Result details card: Reference, Attempt, and SHA-256 all contain ellipses while much of the card's right side is empty. `05-expanded-result-metadata.png`, narrow Results card, reasonably faces a tighter constraint. Separately, `03-job-details-attempts-results.png` and `05-expanded-result-metadata.png`, result heading, split the schema name into `...res` / `ult.v1`.
- **Consequence:** Expanded details do not permit visual verification of a full hash/reference, and mid-token title wrapping makes the result type harder to recognize. Copy symbols are useful, but their presence does not itself make the omitted characters readable.
- **Minimal direction:** Let an expanded wide detail view expose full identifiers with controlled wrapping; retain compact forms in lists. Wrap schema titles at separators rather than through words.
- **Confidence/limit:** High confidence in visible abbreviation and wrapping. Full-value reveal and clipboard behavior remain untested.

**4. Scientific isotope notation varies within neighboring content. Priority: low.**

- **Evidence:** `12-analyses-and-providers.png`: the prediction Analysis card and Magnet description use superscript isotope numbers, while adjacent inference titles and NMRPeak prose use baseline `1H` and `13C`. The same mixture appears in `01-workspace-overview.png`.
- **Consequence:** Readable, but typographically uneven scientific prose slows recognition slightly and weakens the distinction between prose notation and machine names.
- **Minimal direction:** Use consistent isotope typography in reader-facing prose; preserve literal technical keys and JSON unchanged.
- **Confidence/limit:** High confidence in the inconsistency; modest practical impact.

## Strengths to preserve

`07-result-json.png` has clear indentation, monospaced strings, and ample line separation. `08-molecule-browser.png` aligns numbered SMILES rows and copy symbols consistently, while a strong outline distinguishes the displayed candidate; formula subscripts and atom charges are clear. `10-result-dark.png` preserves readable code, candidate strings, and the structure drawing; no contrast failure is established by these screenshots. Metadata labels and values generally form stable scanning columns across cards. `09-about-dialog.png` uses a clear heading and comfortable prose lines. These strengths support retaining the technical content rather than simplifying it away.
