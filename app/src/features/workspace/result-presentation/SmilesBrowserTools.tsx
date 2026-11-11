import {
  createRef, useEffect, useId, useLayoutEffect, useMemo, useRef, useState,
  type RefObject
} from "react";

import { CopyValueButton } from "../../../ui/CopyValueButton";
import { InformationTooltip } from "../InformationTooltip";
import {
  MoleculeLoadingIndicator,
  MoleculeStructure
} from "./MoleculeStructure";
import type { CanonicalizedSmiles } from "./smiles-canonicalization";
import {
  classifyMoleculeFilterInput,
  matchesMoleculeFilter,
  resolveMoleculeFilter,
  type ResolvedMoleculeFilter
} from "./molecule-filter-query";
import {
  findResultSmilesCandidates
} from "./result-smiles-candidates";
import type {
  SmilesCandidateOccurrences
} from "./smiles-like";
import { RESULT_TOOL_LABELS } from "./result-display-presentation";

/**
 * @displayWhen The molecule browser input help is opened.
 * @evidence The parser distinguishes formula and SMILES syntax; the selected grouping controls stereochemical matching.
 */
const MOLECULE_BROWSER_INPUT_HINT = "Enter a formula or SMILES. Use explicit 1s when a formula could be read as SMILES (C1O1). Grouping determines whether SMILES matches include stereochemistry.";

type PreparedSmilesOccurrence = Readonly<{
  canonicalized: CanonicalizedSmiles | undefined;
}>;

type CandidateControls = Readonly<{
  select: RefObject<HTMLButtonElement>;
  copy: RefObject<HTMLButtonElement>;
}>;

type RegroupingFocus = Readonly<{
  index: number;
  target: RefObject<HTMLButtonElement>;
  previous: HTMLButtonElement;
}>;

type VisibleMoleculeSummary = Readonly<{
  distinctMoleculeCount: number;
  unparsedCandidateCount: number;
}>;

const CANDIDATE_GROUPINGS = {
  none: {
    optionLabel: "No group",
    groupLabel: undefined,
    groupIdentityKey: undefined,
    filterIdentityKey: "withoutStereo"
  },
  "stereo-identity": {
    optionLabel: "By stereo identity",
    groupLabel: "Stereo identity",
    groupIdentityKey: "withStereo",
    filterIdentityKey: "withStereo"
  },
  "stereo-isomerism": {
    optionLabel: "By stereo-isomerism",
    groupLabel: "Stereo-isomerism",
    groupIdentityKey: "withoutStereo",
    filterIdentityKey: "withoutStereo"
  }
} as const;

type CandidateGrouping = keyof typeof CANDIDATE_GROUPINGS;

type PreparationState =
  | Readonly<{ source: SmilesCandidateOccurrences; status: "loading" }>
  | Readonly<{ source: SmilesCandidateOccurrences; status: "unavailable" }>
  | Readonly<{
      source: SmilesCandidateOccurrences;
      status: "ready";
      occurrences: readonly PreparedSmilesOccurrence[];
    }>;

type StructureFilterPreparation = Readonly<
  | { source: string; status: "loading" }
  | { source: string; status: "unavailable" }
  | { source: string; status: "not-admitted" }
  | {
      source: string;
      status: "ready";
      canonicalized: CanonicalizedSmiles | undefined;
    }
>;

type ActiveMoleculeFilter = Extract<
  ResolvedMoleculeFilter,
  { kind: "formula" | "structure" }
>;

type MoleculeFilterApplication = Readonly<
  | { kind: "idle" }
  | { kind: "pending"; message: string }
  | { kind: "invalid"; message: string }
  | { kind: "unavailable"; message: string }
  | { kind: "active"; filter: ActiveMoleculeFilter }
>;

const MOLECULE_COLOR_COUNT = 8;

export function SmilesBrowserTools({
  text,
  headingLevel = 4
}: {
  text: string | undefined;
  headingLevel?: 2 | 4;
}) {
  const headingId = useId();
  const informationId = useId();
  const filterStatusId = useId();
  const Heading = headingLevel === 2 ? "h2" : "h4";
  const candidates = useMemo(
    () => text === undefined ? undefined : findResultSmilesCandidates(text),
    [text]
  );
  const candidateControls = useMemo(() => candidates?.values.map(() => ({
    select: createRef<HTMLButtonElement>(), copy: createRef<HTMLButtonElement>()
  })) ?? [], [candidates]);
  const regroupingFocus = useRef<RegroupingFocus>();
  const [selection, setSelection] = useState<Readonly<{
    source: NonNullable<typeof candidates>;
    index: number;
  }>>();
  const [moleculeFilter, setMoleculeFilter] = useState("");
  const [candidateGrouping, setCandidateGrouping] =
    useState<CandidateGrouping>("stereo-isomerism");
  const [expandedGroups, setExpandedGroups] = useState<ReadonlySet<string>>(new Set());
  const [preparation, setPreparation] = useState<PreparationState>();
  const [structureFilterPreparation, setStructureFilterPreparation] =
    useState<StructureFilterPreparation>();
  const currentPreparation = preparation?.source === candidates
    ? preparation
    : undefined;
  const preparedOccurrences = currentPreparation?.status === "ready"
    ? currentPreparation.occurrences
    : undefined;
  const filterInput = useMemo(
    () => classifyMoleculeFilterInput(moleculeFilter),
    [moleculeFilter]
  );
  const structureFilterSource = filterInput.kind === "structure"
    ? filterInput.smiles
    : undefined;
  const currentStructureFilterPreparation = filterInput.kind === "structure" &&
    structureFilterPreparation?.source === filterInput.smiles
    ? structureFilterPreparation
    : undefined;
  const resolvedFilter: ResolvedMoleculeFilter | undefined =
    filterInput.kind !== "structure"
      ? filterInput
      : currentStructureFilterPreparation?.status === "ready"
        ? resolveMoleculeFilter(
            filterInput,
            currentStructureFilterPreparation.canonicalized
          )
        : undefined;
  const filterApplication = moleculeFilterApplication(
    filterInput,
    resolvedFilter,
    currentStructureFilterPreparation,
    currentPreparation
  );
  const filterMessage = moleculeFilterApplicationMessage(filterApplication);
  const visibleCandidateIndexes = candidates === undefined
    ? []
    : candidates.values
        .map((_, index) => index)
        .filter((index) => {
          if (filterApplication.kind !== "active") return true;
          return matchesMoleculeFilter(
            preparedOccurrences?.[index]?.canonicalized,
            filterApplication.filter,
            CANDIDATE_GROUPINGS[candidateGrouping].filterIdentityKey
          );
        });
  const selectedIndex = selection !== undefined &&
    selection.source === candidates &&
    visibleCandidateIndexes.includes(selection.index)
    ? selection.index
    : undefined;
  const selectedCanonicalized = selectedIndex !== undefined &&
    preparedOccurrences !== undefined
    ? preparedOccurrences[selectedIndex]!.canonicalized
    : undefined;
  const visibleOccurrences = preparedOccurrences === undefined
    ? []
    : visibleCandidateIndexes.map((index) => preparedOccurrences[index]!);
  const activeCandidateGrouping = preparedOccurrences === undefined
    ? "none"
    : candidateGrouping;
  const visibleCandidateGroups = groupVisibleCandidateIndexes(
    visibleCandidateIndexes,
    preparedOccurrences,
    activeCandidateGrouping
  );
  const moleculeColorIndexes = preparedOccurrences === undefined
    ? []
    : assignVisibleMoleculeColorIndexes(
        preparedOccurrences,
        visibleCandidateGroups,
        activeCandidateGrouping
      );
  const visibleMoleculeSummary = preparedOccurrences === undefined
    ? undefined
    : summarizeVisibleMolecules(visibleOccurrences);

  const focusedIndex = preparedOccurrences === undefined ? undefined : regroupingFocus.current?.index;
  const groups = visibleCandidateGroups.map((indexes) => {
    const firstIndex = indexes[0];
    const identity = firstIndex === undefined ? undefined : moleculeIdentity(
      preparedOccurrences?.[firstIndex]?.canonicalized, activeCandidateGrouping
    );
    const key = JSON.stringify([activeCandidateGrouping, identity ?? firstIndex]);
    const representative = selectedIndex !== undefined && indexes.includes(selectedIndex)
      ? selectedIndex : firstIndex;
    const revealFocused = !expandedGroups.has(key) && activeCandidateGrouping !== "none" &&
      focusedIndex !== undefined && indexes.includes(focusedIndex) &&
      focusedIndex !== representative;
    return { indexes, key, representative, revealFocused,
      expanded: expandedGroups.has(key) || revealFocused };
  });

  useLayoutEffect(() => {
    const focus = regroupingFocus.current;
    regroupingFocus.current = undefined;
    if (focus === undefined || preparedOccurrences === undefined) return;
    const revealedGroup = groups.find((group) => group.revealFocused);
    if (revealedGroup !== undefined) {
      setExpandedGroups((current) => new Set(current).add(revealedGroup.key));
    }
    // Repair only the control removed by regrouping, without overriding newer focus.
    if (!focus.previous.isConnected && document.activeElement === document.body) {
      focus.target.current?.focus({ preventScroll: true });
    }
  }, [preparedOccurrences, candidateControls]);

  useEffect(() => {
    setMoleculeFilter("");
    setExpandedGroups(new Set());
  }, [candidates]);

  useEffect(() => {
    if (structureFilterSource === undefined) return;
    const source = structureFilterSource;
    let active = true;
    const controller = new AbortController();
    setStructureFilterPreparation({ source, status: "loading" });
    const delay = window.setTimeout(() => {
      async function prepare(): Promise<void> {
        try {
          const runtime = await import("./smiles-preparation-runtime");
          const outcome = await runtime.prepareSmilesFilter(
            source,
            controller.signal
          );
          if (!active) return;
          if (outcome.kind === "not-admitted") {
            setStructureFilterPreparation({ source, status: "not-admitted" });
            return;
          }
          setStructureFilterPreparation({
            source,
            status: "ready",
            canonicalized: outcome.canonicalized
          });
        } catch {
          if (active) setStructureFilterPreparation({
            source,
            status: "unavailable"
          });
        }
      }
      void prepare();
    }, 150);
    return () => {
      active = false;
      window.clearTimeout(delay);
      controller.abort();
    };
  }, [structureFilterSource]);

  useEffect(() => {
    if (candidates === undefined || candidates.values.length === 0) return;
    const source = candidates;
    const candidateValues = source.values;
    let active = true;
    const controller = new AbortController();
    setPreparation({ source, status: "loading" });

    async function prepare(): Promise<void> {
      try {
        const runtime = await import("./smiles-preparation-runtime");
        const canonicalized = await runtime.prepareSmiles(
          candidateValues,
          controller.signal
        );
        if (!active) return;
        for (const [index, controls] of candidateControls.entries()) {
          const target = [controls.select, controls.copy].find((control) =>
            control.current !== null && control.current === document.activeElement);
          const previous = target?.current;
          if (target !== undefined && previous != null) {
            regroupingFocus.current = { index, target, previous };
            break;
          }
        }
        setPreparation({
          source,
          status: "ready",
          occurrences: prepareSmilesOccurrences(canonicalized)
        });
      } catch {
        if (active) setPreparation({ source, status: "unavailable" });
      }
    }

    void prepare();
    return () => {
      active = false;
      controller.abort();
    };
  }, [candidates, candidateControls]);

  return (
    <section className="result-postprocessing" aria-labelledby={headingId}>
      <div className="result-postprocessing-heading">
        <Heading id={headingId}>{RESULT_TOOL_LABELS.moleculeBrowser}</Heading>
        <InformationTooltip
          description={MOLECULE_BROWSER_INPUT_HINT}
          label={RESULT_TOOL_LABELS.moleculeBrowser}
          tooltipId={informationId}
        />
      </div>
      {candidates === undefined ? (
        <p>SMILES-like text can only be detected in UTF-8 text results.</p>
      ) : candidates.values.length === 0 ? (
        <p>
          {candidates.truncated
            ? "No SMILES-like text detected in the bounded search."
            : "No SMILES-like text detected."}
        </p>
      ) : (
        <>
          <div className="smiles-postprocessing-layout">
            <section
              className="smiles-candidate-pane"
              aria-label="SMILES-like text"
            >
              <div className="smiles-candidate-controls">
                <input
                  aria-describedby={filterMessage === undefined
                    ? undefined
                    : filterStatusId}
                  aria-invalid={filterApplication.kind === "invalid"
                    ? "true"
                    : undefined}
                  aria-label="Filter by molecular formula or SMILES"
                  className="smiles-molecule-filter"
                  type="search"
                  value={moleculeFilter}
                  placeholder="Formula or SMILES"
                  onKeyDown={(event) => {
                    if (event.key !== "Escape") return;
                    event.preventDefault();
                    setMoleculeFilter("");
                  }}
                  onChange={(event) => setMoleculeFilter(event.currentTarget.value)}
                />
                <select
                  aria-label="Group candidates"
                  className="smiles-grouping-control"
                  disabled={preparedOccurrences === undefined}
                  value={candidateGrouping}
                  onChange={(event) => setCandidateGrouping(
                    event.currentTarget.value as CandidateGrouping
                  )}
                >
                  {Object.entries(CANDIDATE_GROUPINGS).map(
                    ([value, definition]) => (
                      <option value={value} key={value}>
                        {definition.optionLabel}
                      </option>
                    )
                  )}
                </select>
              </div>
              <div className="smiles-candidate-results">
                {filterMessage === undefined ? null : (
                  <p
                    className={filterStatusClass(filterApplication)}
                    id={filterStatusId}
                    role="status"
                  >
                    {filterMessage}
                  </p>
                )}
                {filterApplication.kind === "active" &&
                visibleCandidateIndexes.length === 0 ? (
                  <p role="status">No matches.</p>
                ) : (
                  <div className="smiles-candidate-list">
                    {groups.map(({ indexes, key: groupKey, expanded, representative }, groupIndex) => {
                      const displayedIndexes = expanded || activeCandidateGrouping === "none"
                        ? indexes
                        : representative === undefined ? [] : [representative];
                      return (
                      <section
                        className="smiles-candidate-group"
                        aria-label={candidateGroupLabel(
                          activeCandidateGrouping,
                          groupIndex
                        )}
                        key={groupKey}
                      >
                        <ol className="smiles-candidate-group-items">
                          {displayedIndexes.map((index, position) => {
                            const smiles = candidates.values[index]!;
                            const compared = preparedOccurrences === undefined
                              ? undefined
                              : preparedOccurrences[index]!;
                            return (
                              <SmilesCandidateOccurrence
                                compared={compared}
                                controls={candidateControls[index]!}
                                groupToggle={activeCandidateGrouping !== "none" && position === 0 && indexes.length > 1 ? {
                                  expanded,
                                  count: indexes.length,
                                  onToggle: () => setExpandedGroups((current) => {
                                    const next = new Set(current);
                                    if (expanded) next.delete(groupKey);
                                    else next.add(groupKey);
                                    return next;
                                  })
                                } : undefined}
                                index={index}
                                key={position === 0 ? "representative" : `${index}:${smiles}`}
                                moleculeColorIndex={moleculeColorIndexes[index]}
                                onSelect={() => setSelection({
                                  source: candidates,
                                  index
                                })}
                                selected={selectedIndex === index}
                                smiles={smiles}
                              />
                            );
                          })}
                        </ol>
                      </section>
                    ); })}
                  </div>
                )}
              </div>
              <div className="smiles-candidate-notes">
                {visibleMoleculeSummary === undefined ||
                visibleCandidateIndexes.length === 0 ? null : (
                  <p className="smiles-molecule-count" role="status">
                    {moleculeCountDiagnostic(visibleMoleculeSummary)}
                  </p>
                )}
                {candidates.truncated ? (
                  <p className="message-hint">
                    Candidate search was limited; the full result may contain
                    more SMILES-like text.
                  </p>
                ) : null}
                {currentPreparation === undefined ||
                currentPreparation.status === "loading" ? (
                  <p className="message-hint" role="status">
                    Comparing parsed structures.
                  </p>
                ) : currentPreparation.status === "unavailable" ? (
                  <p className="message-warning" role="status">
                    Browser chemistry tools are unavailable.
                  </p>
                ) : null}
              </div>
            </section>
            {selectedIndex === undefined ? (
              <div
                className="molecule-depiction molecule-depiction-empty"
                aria-hidden="true"
              />
            ) : selectedCanonicalized !== undefined ? (
              <MoleculeStructure
                smiles={selectedCanonicalized.smiles}
                formula={selectedCanonicalized.formula}
              />
            ) : preparedOccurrences !== undefined ? (
              <MoleculePreviewMessage
                message="This candidate could not be prepared for drawing."
                tone="warning"
              />
            ) : currentPreparation?.status === "unavailable" ? (
              <MoleculePreviewMessage
                message="The browser chemistry tools are unavailable."
                tone="warning"
              />
            ) : (
              <MoleculePreviewLoading />
            )}
          </div>
        </>
      )}
    </section>
  );
}

function SmilesCandidateOccurrence({
  compared,
  controls,
  groupToggle,
  index,
  moleculeColorIndex,
  onSelect,
  selected,
  smiles
}: Readonly<{
  compared: PreparedSmilesOccurrence | undefined;
  controls: CandidateControls;
  groupToggle: Readonly<{ expanded: boolean; count: number; onToggle: () => void }> | undefined;
  index: number;
  moleculeColorIndex: number | undefined;
  onSelect: () => void;
  selected: boolean;
  smiles: string;
}>) {
  const ordinal = index + 1;
  const notCompared = compared !== undefined &&
    compared.canonicalized === undefined;
  const accessibleLabel = `${ordinal}. ${smiles}${
    notCompared ? " Not compared" : ""
  }`;
  const groupToggleLabel = groupToggle === undefined ? undefined :
    `${groupToggle.expanded ? "Collapse" : "Expand"} group of ${groupToggle.count} molecules`;
  return (
    <li className="smiles-candidate-row">
      <button
        type="button"
        ref={controls.select}
        className="smiles-candidate-select"
        data-molecule-color={moleculeColorIndex}
        aria-label={accessibleLabel}
        title={accessibleLabel}
        aria-pressed={selected}
        onClick={onSelect}
      >
        <span className="smiles-candidate-number">{ordinal}.</span>
        <code title={smiles}>{smiles}</code>
        {notCompared ? (
          <span className="smiles-candidate-unclassified">Not compared</span>
        ) : null}
      </button>
      {groupToggle === undefined ? null : <button
        type="button"
        className="smiles-candidate-group-toggle"
        aria-expanded={groupToggle.expanded}
        aria-label={groupToggleLabel}
        title={groupToggleLabel}
        onClick={groupToggle.onToggle}
      >{groupToggle.expanded ? "−" : "+"}{groupToggle.count - 1}</button>}
      <CopyValueButton
        ref={controls.copy}
        value={smiles}
        label={`SMILES candidate ${ordinal}`}
      />
    </li>
  );
}

function groupVisibleCandidateIndexes(
  visibleCandidateIndexes: readonly number[],
  occurrences: readonly PreparedSmilesOccurrence[] | undefined,
  grouping: CandidateGrouping
): readonly (readonly number[])[] {
  const definition = CANDIDATE_GROUPINGS[grouping];
  if (definition.groupIdentityKey === undefined || occurrences === undefined) {
    return [visibleCandidateIndexes];
  }
  const groups = new Map<string, number[]>();
  for (const index of visibleCandidateIndexes) {
    const canonicalized = occurrences[index]!.canonicalized;
    const identity = moleculeIdentity(canonicalized, grouping) ??
      `unparsed:${index}`;
    const group = groups.get(identity);
    if (group === undefined) {
      groups.set(identity, [index]);
    } else {
      group.push(index);
    }
  }
  return [...groups.values()]
    .sort((left, right) => right.length - left.length);
}

function candidateGroupLabel(
  grouping: CandidateGrouping,
  groupIndex: number
): string | undefined {
  const groupLabel = CANDIDATE_GROUPINGS[grouping].groupLabel;
  return groupLabel === undefined
    ? undefined
    : `${groupLabel} group ${groupIndex + 1}`;
}

function prepareSmilesOccurrences(
  canonicalized: readonly (CanonicalizedSmiles | undefined)[]
): readonly PreparedSmilesOccurrence[] {
  return Object.freeze(canonicalized.map((candidate) => Object.freeze({
    canonicalized: candidate
  })));
}

function assignVisibleMoleculeColorIndexes(
  occurrences: readonly PreparedSmilesOccurrence[],
  visibleGroups: readonly (readonly number[])[],
  grouping: CandidateGrouping
): readonly (number | undefined)[] {
  if (grouping !== "none") {
    const colorIndexes = Array<number | undefined>(occurrences.length)
      .fill(undefined);
    visibleGroups.forEach((indexes, groupIndex) => {
      const colorIndex = groupIndex % MOLECULE_COLOR_COUNT;
      for (const index of indexes) {
        if (occurrences[index]!.canonicalized !== undefined) {
          colorIndexes[index] = colorIndex;
        }
      }
    });
    return colorIndexes;
  }

  const colorByIdentity = new Map<string, number>();
  return occurrences.map(({ canonicalized }) => {
    const identity = moleculeIdentity(canonicalized, grouping);
    if (identity === undefined) return undefined;
    let colorIndex = colorByIdentity.get(identity);
    if (colorIndex === undefined) {
      colorIndex = colorByIdentity.size % MOLECULE_COLOR_COUNT;
      colorByIdentity.set(identity, colorIndex);
    }
    return colorIndex;
  });
}

function moleculeIdentity(
  canonicalized: CanonicalizedSmiles | undefined,
  grouping: CandidateGrouping
): string | undefined {
  if (canonicalized === undefined) return undefined;
  const identityKey = CANDIDATE_GROUPINGS[grouping].groupIdentityKey ?? "withStereo";
  return canonicalized[identityKey];
}

function moleculeFilterApplication(
  input: ReturnType<typeof classifyMoleculeFilterInput>,
  resolved: ResolvedMoleculeFilter | undefined,
  structurePreparation: StructureFilterPreparation | undefined,
  candidatePreparation: PreparationState | undefined
): MoleculeFilterApplication {
  if (input.kind === "none") return { kind: "idle" };
  if (structurePreparation?.status === "unavailable") return {
    kind: "unavailable",
    message: "Filtering is unavailable; all candidates are shown."
  };
  if (structurePreparation?.status === "not-admitted") return {
    kind: "unavailable",
    message: "This SMILES is too long for browser filtering; all candidates are shown."
  };
  if (resolved === undefined) return {
    kind: "pending",
    message: "Preparing the SMILES filter."
  };
  if (resolved.kind === "invalid") {
    return {
      kind: "invalid",
      message: "Enter a valid molecular formula or complete SMILES."
    };
  }
  if (candidatePreparation?.status === "unavailable") return {
    kind: "unavailable",
    message: "Filtering is unavailable; all candidates are shown."
  };
  if (candidatePreparation?.status !== "ready") return {
    kind: "pending",
    message: "Preparing candidates for filtering."
  };
  if (resolved.kind === "none") return { kind: "idle" };
  return { kind: "active", filter: resolved };
}

function moleculeFilterApplicationMessage(
  application: MoleculeFilterApplication
): string | undefined {
  return "message" in application ? application.message : undefined;
}

function filterStatusClass(application: MoleculeFilterApplication): string {
  if (application.kind === "invalid") return "message-error";
  if (application.kind === "unavailable") return "message-warning";
  return "message-hint";
}

function summarizeVisibleMolecules(
  occurrences: readonly PreparedSmilesOccurrence[]
): VisibleMoleculeSummary {
  const moleculeIdentities = new Set<string>();
  let unparsedCandidateCount = 0;
  for (const { canonicalized } of occurrences) {
    if (canonicalized === undefined) {
      unparsedCandidateCount += 1;
    } else {
      moleculeIdentities.add(canonicalized.withStereo);
    }
  }
  return {
    distinctMoleculeCount: moleculeIdentities.size,
    unparsedCandidateCount
  };
}

function moleculeCountDiagnostic(summary: VisibleMoleculeSummary): string {
  const { distinctMoleculeCount, unparsedCandidateCount } = summary;
  if (distinctMoleculeCount === 0 && unparsedCandidateCount > 0) {
    return `Distinct molecule count unavailable; ${candidateCount(
      unparsedCandidateCount
    )} not compared`;
  }
  const count = `${distinctMoleculeCount} distinct ${distinctMoleculeCount === 1
    ? "molecule"
    : "molecules"} shown`;
  return unparsedCandidateCount === 0
    ? count
    : `At least ${count}; ${candidateCount(unparsedCandidateCount)} not compared`;
}

function candidateCount(count: number): string {
  return `${count} ${count === 1 ? "candidate" : "candidates"}`;
}


function MoleculePreviewLoading() {
  return (
    <section
      className="molecule-depiction molecule-depiction-placeholder"
      aria-label={RESULT_TOOL_LABELS.structurePreview}
    >
      <MoleculeLoadingIndicator label="Preparing structure" />
    </section>
  );
}

function MoleculePreviewMessage({
  message,
  tone = "hint"
}: {
  message: string;
  tone?: "hint" | "warning";
}) {
  return (
    <section
      className="molecule-depiction molecule-depiction-placeholder"
      aria-label={RESULT_TOOL_LABELS.structurePreview}
    >
      <p className={`message-${tone}`}>{message}</p>
    </section>
  );
}
