# Hierarchy and task comprehension

The interface exposes a useful scientific object model, but the captured layouts make users reconstruct its relationships across distant panes. The most useful change is to keep the current job and its analysis context visible while choosing inputs, providers, or results. A second priority is bringing the scientific result ahead of the full provenance record without removing that record.

I directly inspected all 12 supplied PNGs, `01-workspace-overview.png` through `12-analyses-and-providers.png`, using their rendered images and the supplied index (2026-11-14, revision `0cd088a6`). This review applies the UI/UX Quality skill to information hierarchy, orientation, grouping, and task comprehension only. Screenshots establish visible presentation; they do not establish navigation behavior, tooltips, keyboard access, persistence, or how scientists actually use these views.

## 1. High impact: the current task loses its anchor across the horizontal workspace

**Visible evidence.** In `01-workspace-overview.png`, the viewport contains Credentials, Projects, Analyses, Providers, and Uploads; Jobs and results are outside the frame. In `03-job-details-attempts-results.png`, Jobs, Job details, Attempts, and Results are visible, while the selected project and analysis description are outside the frame. In `12-analyses-and-providers.png`, “For this Job” choices appear in Providers and Uploads, but the job’s name is outside the viewport. The 720px capture, `11-narrow-jobs.png`, fits Jobs and Job details, with only a sliver of the next pane visible.

**Likely human consequence.** Users making a provider/input decision must remember which job those controls affect; users inspecting an execution must remember its broader project and scientific analysis. Horizontal adjacency communicates a sequence only while enough of that sequence fits on screen. This is particularly consequential when several similar jobs differ by input modality or provider.

**Smallest useful direction.** Add a compact, persistent current-context summary naming the project, job, and analysis wherever job-scoped decisions occur. Provide a clearly named route to the related attempt/result within that context. Preserve the useful separate object panes; first address orientation rather than assuming the whole workspace needs replacement.

**Needs interaction/research.** Whether pane navigation already provides strong arrival cues or shortcuts, and whether users routinely compare multiple panes, cannot be determined here.

## 2. High impact: the result’s scientific content follows a large provenance and input preamble

**Visible evidence.** In `06-result-overview.png`, the opening viewport shows expanded result references, provider, byte size, attempt, timestamp, hash, job metadata, and raw input JSON. “Result content” begins near the bottom. In `07-result-json.png`, a substantial formatted-JSON panel and download precede the Molecule browser. The selected structure appears clearly in the detailed `08-molecule-browser.png` and in the lower region of `10-result-dark.png`.

**Likely human consequence.** For a scientist trying to inspect proposed structures, the strongest initial hierarchy answers “what artifact is this?” before “what did the analysis produce?” The needed structure-level evidence is farther down than the administrative context. Provenance is valuable here; its placement and initial expansion are the issue, not its technical nature.

**Smallest useful direction.** Give the opening result area a compact job/provider identity plus an immediate candidate summary or route to the molecule browser. Retain full references, hashes, raw JSON, and download as readily available evidence. Let the visual structure browser and serialized artifact remain distinct: they support different legitimate tasks.

**Needs interaction/research.** Confirm whether the initial result view normally opens with this metadata expanded and whether primary users arrive to inspect structures, audit delivery, or download data.

## 3. Medium impact: scientific input distinctions are explicit in the catalogue but fragile in job context

**Visible evidence.** `01-workspace-overview.png` and `12-analyses-and-providers.png`, Analyses pane, distinguish unassigned proton/carbon peak lists plus formula, proton peak lists alone, and a proton spectrum plus formula in readable descriptions. In `03-job-details-attempts-results.png`, the Job details analysis value is shortened to `mol_from..._formula`; the selected job’s list value wraps as `mol_from_1h_13c_for` / `mula`. In `04-jobs-filter-suggestions.png`, suggestions contain only technical identifiers.

**Likely human consequence.** The distinctions that determine whether an input is appropriate become harder to verify exactly where the user inspects or filters jobs. Similar abbreviated identifiers require recall of the catalogue descriptions.

**Smallest useful direction.** Preserve a short, readable scientific analysis label in current-job context and pair filter identifiers with their distinguishing input modality. Keep exact identifiers copyable for reproducibility; do not collapse scientifically different analyses into a generic “structure prediction” label.

## 4. Medium impact: job and attempt states need a visible relationship

**Visible evidence.** `03-job-details-attempts-results.png` shows the selected job as “Open,” an adjacent attempt as “Succeeded,” and an available result. `06-result-overview.png` also retains “Open” in the job context of an existing result. The headings distinguish the objects, but no visible explanation relates these states.

**Likely human consequence.** A user can reasonably wonder whether further work remains, whether the job permits more attempts, or whether the result is final. This is a comprehension question, not evidence of inconsistent execution state.

**Smallest useful direction.** Express job availability separately from attempt outcome in a brief contextual summary, using the actual lifecycle meaning. Verify that meaning before changing labels.

## Preserve these strengths

The selected job repeats its name in the adjacent detail pane (`03`), supporting local orientation. Analysis descriptions preserve meaningful scientific differences (`12`). The molecule browser pairs a visibly selected numbered candidate with a large structure, formula, and SMILES, and states “10 distinct molecules shown” (`08`); this is a concrete, useful object-to-detail relationship worth retaining.
