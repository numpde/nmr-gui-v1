import { useEffect, useId, useMemo, useState } from "react";

import { CopyValueButton } from "../../../ui/CopyValueButton";
import {
  MoleculeLoadingIndicator,
  MoleculeStructure
} from "./MoleculeStructure";
import {
  relateEarlierSmiles,
  type EarlierSmilesRelations
} from "./smiles-comparison";
import type { CanonicalizedSmiles } from "./smiles-canonicalization";
import {
  findSmilesLikeCandidates,
  type SmilesLikeCandidates
} from "./smiles-like";
import { matchesMolecularFormulaFilter } from "./smiles-formula-filter";

type PreparedSmilesOccurrence = Readonly<{
  canonicalized: CanonicalizedSmiles | undefined;
  moleculeColorIndex: number | undefined;
  relations: EarlierSmilesRelations;
}>;

type VisibleMoleculeSummary = Readonly<{
  distinctMoleculeCount: number;
  unparsedCandidateCount: number;
}>;

type CandidateGrouping = "none" | "stereo-identity" | "stereo-isomerism";

type VisibleCandidateGroup = Readonly<{
  indexes: readonly number[];
  stereoIdentityCount: number;
  identityAvailable: boolean;
}>;

type PreparationState =
  | Readonly<{ source: SmilesLikeCandidates; status: "loading" }>
  | Readonly<{ source: SmilesLikeCandidates; status: "unavailable" }>
  | Readonly<{
      source: SmilesLikeCandidates;
      status: "ready";
      occurrences: readonly PreparedSmilesOccurrence[];
    }>;

const SAME_STRUCTURE_DESCRIPTION =
  "Browser-parser match, with stereochemistry";
const SAME_WITHOUT_STEREO_DESCRIPTION =
  "Browser-parser match, ignoring stereochemistry";
const MOLECULE_COLOR_COUNT = 8;

export function SmilesBrowserTools({
  text
}: {
  text: string | undefined;
}) {
  const headingId = useId();
  const candidates = useMemo(
    () => text === undefined ? undefined : findSmilesLikeCandidates(text),
    [text]
  );
  const [selection, setSelection] = useState<Readonly<{
    source: NonNullable<typeof candidates>;
    index: number;
  }>>();
  const [formulaFilter, setFormulaFilter] = useState("");
  const [candidateGrouping, setCandidateGrouping] =
    useState<CandidateGrouping>("none");
  const [preparation, setPreparation] = useState<PreparationState>();
  const formulaQuery = formulaFilter;
  const currentPreparation = preparation?.source === candidates
    ? preparation
    : undefined;
  const visibleCandidateIndexes = candidates === undefined
    ? []
    : candidates.values.flatMap((_, index) => {
        if (formulaQuery === "" || currentPreparation?.status !== "ready") {
          return [index];
        }
        const formula = currentPreparation.occurrences[index]?.canonicalized?.formula;
        return formula !== undefined && matchesMolecularFormulaFilter(formula, formulaQuery)
          ? [index]
          : [];
      });
  const selectedCandidateIndex = selection !== undefined && selection.source === candidates
    ? selection.index
    : undefined;
  const selectedIndex = selectedCandidateIndex !== undefined &&
    visibleCandidateIndexes.includes(selectedCandidateIndex)
    ? selectedCandidateIndex
    : undefined;
  const selected = selectedIndex === undefined
    ? undefined
    : candidates?.values[selectedIndex];
  const selectedCanonicalized = selectedIndex !== undefined &&
    currentPreparation?.status === "ready"
    ? currentPreparation.occurrences[selectedIndex]?.canonicalized
    : undefined;
  const visibleOccurrences = currentPreparation?.status === "ready"
    ? visibleCandidateIndexes.flatMap((index) => {
        const occurrence = currentPreparation.occurrences[index];
        return occurrence === undefined ? [] : [occurrence];
      })
    : [];
  const activeCandidateGrouping = currentPreparation?.status === "ready"
    ? candidateGrouping
    : "none";
  const visibleCandidateGroups = groupVisibleCandidateIndexes(
    visibleCandidateIndexes,
    currentPreparation?.status === "ready"
      ? currentPreparation.occurrences
      : undefined,
    activeCandidateGrouping
  );
  const hasSameStructure = visibleOccurrences.some(
    ({ relations }) => relations.sameStructure.length > 0
  );
  const hasSameWithoutStereo = visibleOccurrences.some(
    ({ relations }) => relations.sameWithoutStereo.length > 0
  );
  const visibleMoleculeSummary = currentPreparation?.status === "ready"
    ? summarizeVisibleMolecules(
        visibleCandidateIndexes,
        currentPreparation.occurrences
      )
    : undefined;

  useEffect(() => {
    setFormulaFilter("");
  }, [candidates]);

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
        const moleculeColorIndexes = assignMoleculeColorIndexes(canonicalized);
        const occurrences = relateEarlierSmiles(canonicalized).map(
          (relations, index) => Object.freeze({
            canonicalized: canonicalized[index],
            moleculeColorIndex: moleculeColorIndexes[index],
            relations
          })
        );
        setPreparation({
          source,
          status: "ready",
          occurrences: Object.freeze(occurrences)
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
  }, [candidates]);

  return (
    <section className="result-postprocessing" aria-labelledby={headingId}>
      <h4 id={headingId}>Browser tools</h4>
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
                <label className="field smiles-formula-filter">
                  <span>Filter by molecular formula</span>
                  <input
                    type="search"
                    value={formulaFilter}
                    placeholder="e.g. C6H6 or C13*"
                    onKeyDown={(event) => {
                      if (event.key !== "Escape") return;
                      event.preventDefault();
                      setFormulaFilter("");
                    }}
                    onChange={(event) => setFormulaFilter(event.currentTarget.value)}
                  />
                </label>
                <label className="field smiles-grouping-control">
                  <span>Group candidates</span>
                  <select
                    disabled={currentPreparation?.status !== "ready"}
                    value={candidateGrouping}
                    onChange={(event) => setCandidateGrouping(
                      event.currentTarget.value as CandidateGrouping
                    )}
                  >
                    <option value="none">No group</option>
                    <option value="stereo-identity">By stereo identity</option>
                    <option value="stereo-isomerism">By stereo-isomerism</option>
                  </select>
                </label>
              </div>
              {visibleCandidateIndexes.length === 0 ? (
                <p role="status">No candidates match molecular formula “{formulaFilter.trim()}”.</p>
              ) : (
                <div className="smiles-candidate-list">
                  {visibleCandidateGroups.map((group, groupIndex) => (
                    <section
                      className={activeCandidateGrouping === "none"
                        ? "smiles-candidate-group"
                        : "smiles-candidate-group smiles-candidate-group--merged"}
                      aria-label={candidateGroupLabel(
                        activeCandidateGrouping,
                        groupIndex
                      )}
                      key={`${activeCandidateGrouping}:${group.indexes[0]}`}
                    >
                      {activeCandidateGrouping === "none" ? null : (
                        <p className="smiles-candidate-group-summary">
                          {candidateGroupSummary(activeCandidateGrouping, group)}
                        </p>
                      )}
                      <ol className="smiles-candidate-group-items">
                        {group.indexes.map((index) => {
                          const smiles = candidates.values[index]!;
                          const compared = currentPreparation?.status === "ready"
                            ? currentPreparation.occurrences[index]
                            : undefined;
                          return (
                            <SmilesCandidateOccurrence
                              compared={compared}
                              index={index}
                              key={`${index}:${smiles}`}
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
                  ))}
                </div>
              )}
              <div className="smiles-candidate-notes">
                {visibleMoleculeSummary === undefined ? null : (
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
                ) : hasSameStructure || hasSameWithoutStereo ? (
                  <p className="smiles-comparison-legend">
                    {hasSameStructure ? (
                      <span><b>≡</b> {SAME_STRUCTURE_DESCRIPTION}</span>
                    ) : null}
                    {hasSameWithoutStereo ? (
                      <span><b>≈</b> {SAME_WITHOUT_STEREO_DESCRIPTION}</span>
                    ) : null}
                  </p>
                ) : null}
              </div>
            </section>
            {selected === undefined ? (
              <div
                className="molecule-depiction molecule-depiction-placeholder"
                aria-hidden="true"
              />
            ) : selectedCanonicalized !== undefined ? (
              <MoleculeStructure
                smiles={selectedCanonicalized.smiles}
                formula={selectedCanonicalized.formula}
              />
            ) : currentPreparation?.status === "ready" ? (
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
  index,
  onSelect,
  selected,
  smiles
}: Readonly<{
  compared: PreparedSmilesOccurrence | undefined;
  index: number;
  onSelect: () => void;
  selected: boolean;
  smiles: string;
}>) {
  const ordinal = index + 1;
  return (
    <li className="smiles-candidate-row">
      <button
        type="button"
        className="smiles-candidate-select"
        data-molecule-color={compared?.moleculeColorIndex}
        aria-label={candidateLabel(ordinal, smiles, compared)}
        aria-pressed={selected}
        onClick={onSelect}
      >
        <span className="smiles-candidate-number">{ordinal}.</span>
        <code title={smiles}>{smiles}</code>
        {compared === undefined ? null : (
          <SmilesRelations
            canonicalized={compared.canonicalized}
            relations={compared.relations}
          />
        )}
      </button>
      <CopyValueButton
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
): readonly VisibleCandidateGroup[] {
  if (grouping === "none" || occurrences === undefined) {
    return [{
      indexes: visibleCandidateIndexes,
      stereoIdentityCount: 0,
      identityAvailable: false
    }];
  }
  const groups = new Map<string, number[]>();
  for (const index of visibleCandidateIndexes) {
    const canonicalized = occurrences[index]?.canonicalized;
    const identity = canonicalized === undefined
      ? `unparsed:${index}`
      : grouping === "stereo-identity"
        ? canonicalized.withStereo
        : canonicalized.withoutStereo;
    const group = groups.get(identity);
    if (group === undefined) {
      groups.set(identity, [index]);
    } else {
      group.push(index);
    }
  }
  return [...groups.values()]
    .sort((left, right) => right.length - left.length)
    .map((indexes) => {
      const stereoIdentities = indexes.flatMap((index) => {
        const canonicalized = occurrences[index]?.canonicalized;
        return canonicalized === undefined ? [] : [canonicalized.withStereo];
      });
      return {
        indexes,
        stereoIdentityCount: new Set(stereoIdentities).size,
        identityAvailable: stereoIdentities.length > 0
      };
    });
}

function candidateGroupLabel(
  grouping: CandidateGrouping,
  groupIndex: number
): string | undefined {
  if (grouping === "none") return undefined;
  const subject = grouping === "stereo-identity"
    ? "Stereo identity"
    : "Stereo-isomerism";
  return `${subject} group ${groupIndex + 1}`;
}

function candidateGroupSummary(
  grouping: Exclude<CandidateGrouping, "none">,
  group: VisibleCandidateGroup
): string {
  const occurrences = `${group.indexes.length} ${
    group.indexes.length === 1 ? "occurrence" : "occurrences"
  }`;
  if (!group.identityAvailable) return `Identity unavailable · ${occurrences}`;
  if (grouping === "stereo-identity") {
    return `Stereo identity · ${occurrences}`;
  }
  const stereoIdentities = `${group.stereoIdentityCount} ${
    group.stereoIdentityCount === 1 ? "stereo identity" : "stereo identities"
  }`;
  return `Stereoisomer family · ${stereoIdentities} · ${occurrences}`;
}

function assignMoleculeColorIndexes(
  canonicalized: readonly (CanonicalizedSmiles | undefined)[]
): readonly (number | undefined)[] {
  const colorByIdentity = new Map<string, number>();
  return canonicalized.map((candidate) => {
    if (candidate === undefined) return undefined;
    const existing = colorByIdentity.get(candidate.withStereo);
    if (existing !== undefined) return existing;
    const assigned = colorByIdentity.size % MOLECULE_COLOR_COUNT;
    colorByIdentity.set(candidate.withStereo, assigned);
    return assigned;
  });
}

function summarizeVisibleMolecules(
  visibleCandidateIndexes: readonly number[],
  occurrences: readonly PreparedSmilesOccurrence[]
): VisibleMoleculeSummary {
  const moleculeIdentities: string[] = [];
  let unparsedCandidateCount = 0;
  for (const index of visibleCandidateIndexes) {
    const canonicalized = occurrences[index]?.canonicalized;
    if (canonicalized === undefined) {
      unparsedCandidateCount += 1;
    } else {
      moleculeIdentities.push(canonicalized.withStereo);
    }
  }
  return {
    distinctMoleculeCount: new Set(moleculeIdentities).size,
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

function hasEarlierRelation(relations: EarlierSmilesRelations): boolean {
  return relations.sameStructure.length > 0 ||
    relations.sameWithoutStereo.length > 0;
}

function SmilesRelations({
  canonicalized,
  relations
}: {
  canonicalized: CanonicalizedSmiles | undefined;
  relations: EarlierSmilesRelations;
}) {
  if (canonicalized === undefined) {
    return <span className="smiles-candidate-unclassified">Not compared</span>;
  }
  if (!hasEarlierRelation(relations)) return null;
  return (
    <span className="smiles-candidate-relations">
      <RelationReferences
        symbol="≡"
        ordinals={relations.sameStructure}
      />
      <RelationReferences
        symbol="≈"
        ordinals={relations.sameWithoutStereo}
      />
    </span>
  );
}

function RelationReferences({
  symbol,
  ordinals
}: {
  symbol: "≡" | "≈";
  ordinals: readonly number[];
}) {
  if (ordinals.length === 0) return null;
  const references = formatOrdinalReferences(ordinals);
  return (
    <span aria-hidden="true">{symbol} {references}</span>
  );
}

function candidateLabel(
  ordinal: number,
  smiles: string,
  compared: PreparedSmilesOccurrence | undefined
): string {
  const parts = [`${ordinal}.`, smiles];
  if (compared?.canonicalized === undefined) {
    if (compared !== undefined) parts.push("Not compared");
    return parts.join(" ");
  }
  if (compared.relations.sameStructure.length > 0) {
    parts.push(
      `${SAME_STRUCTURE_DESCRIPTION}: ${formatOrdinalReferences(
        compared.relations.sameStructure
      )}`
    );
  }
  if (compared.relations.sameWithoutStereo.length > 0) {
    parts.push(
      `${SAME_WITHOUT_STEREO_DESCRIPTION}: ${formatOrdinalReferences(
        compared.relations.sameWithoutStereo
      )}`
    );
  }
  return parts.join(" ");
}

function formatOrdinalReferences(ordinals: readonly number[]): string {
  return ordinals.map((ordinal) => `#${ordinal}`).join(", ");
}

function MoleculePreviewLoading() {
  return (
    <section
      className="molecule-depiction molecule-depiction-placeholder"
      aria-label="Structure preview"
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
      aria-label="Structure preview"
    >
      <p className={`message-${tone}`}>{message}</p>
    </section>
  );
}
