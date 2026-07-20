import { useEffect, useId, useMemo, useRef, useState } from "react";

import {
  relateEarlierSmiles,
  type EarlierSmilesRelations
} from "./smiles-comparison";
import type { CanonicalSmilesIdentity } from "./smiles-canonicalization";
import {
  findSmilesLikeCandidates,
  type SmilesLikeCandidates
} from "./smiles-like";

type ComparedSmilesOccurrence = Readonly<{
  identity: CanonicalSmilesIdentity | undefined;
  relations: EarlierSmilesRelations;
}>;

type ComparisonState =
  | Readonly<{ source: SmilesLikeCandidates; status: "loading" }>
  | Readonly<{ source: SmilesLikeCandidates; status: "unavailable" }>
  | Readonly<{
      source: SmilesLikeCandidates;
      status: "ready";
      occurrences: readonly ComparedSmilesOccurrence[];
    }>;

const SAME_STRUCTURE_DESCRIPTION =
  "Same structure, including specified stereochemistry";
const SAME_WITHOUT_STEREO_DESCRIPTION =
  "Same structure when stereochemistry is ignored";

export function SmilesPostprocessing({
  text
}: {
  text: string | undefined;
}) {
  const headingId = useId();
  const candidateHeadingId = useId();
  const emptyDepictionHeadingId = useId();
  const candidates = useMemo(
    () => text === undefined ? undefined : findSmilesLikeCandidates(text),
    [text]
  );
  const [selection, setSelection] = useState<Readonly<{
    source: NonNullable<typeof candidates>;
    index: number;
  }>>();
  const [comparison, setComparison] = useState<ComparisonState>();
  const selectedIndex = selection !== undefined && selection.source === candidates
    ? selection.index
    : undefined;
  const selected = selectedIndex === undefined
    ? undefined
    : candidates?.values[selectedIndex];
  const currentComparison = comparison?.source === candidates
    ? comparison
    : undefined;

  useEffect(() => {
    if (candidates === undefined || candidates.values.length === 0) return;
    const source = candidates;
    const candidateValues = source.values;
    let active = true;
    const controller = new AbortController();
    setComparison({ source, status: "loading" });

    async function compare(): Promise<void> {
      try {
        const runtime = await import("./smiles-comparison-runtime");
        const identities = await runtime.compareSmiles(
          candidateValues,
          controller.signal
        );
        if (!active) return;
        const occurrences = relateEarlierSmiles(identities).map(
          (relations, index) => Object.freeze({
            identity: identities[index],
            relations
          })
        );
        setComparison({
          source,
          status: "ready",
          occurrences: Object.freeze(occurrences)
        });
      } catch {
        if (active) setComparison({ source, status: "unavailable" });
      }
    }

    void compare();
    return () => {
      active = false;
      controller.abort();
    };
  }, [candidates]);

  return (
    <section className="result-postprocessing" aria-labelledby={headingId}>
      <h5 id={headingId}>Postprocessing</h5>
      {candidates === undefined ? (
        <p>SMILES-like strings can only be detected in UTF-8 text results.</p>
      ) : candidates.values.length === 0 ? (
        <p>No SMILES-like strings detected.</p>
      ) : (
        <>
          <p>
            Possible SMILES found in the result. Detection, comparison, and
            depiction are browser aids, not chemical validation.
          </p>
          <div className="smiles-postprocessing-layout">
            <section
              className="smiles-candidate-pane"
              aria-labelledby={candidateHeadingId}
            >
              <h6 id={candidateHeadingId}>Possible SMILES</h6>
              <ol
                className="smiles-candidate-list"
                aria-labelledby={candidateHeadingId}
              >
                {candidates.values.map((smiles, index) => {
                  const compared = currentComparison?.status === "ready"
                    ? currentComparison.occurrences[index]
                    : undefined;
                  return <li key={`${index}:${smiles}`}>
                    <button
                      type="button"
                      aria-label={candidateLabel(index + 1, smiles, compared)}
                      aria-pressed={selectedIndex === index}
                      onClick={() => setSelection({ source: candidates, index })}
                    >
                      <span className="smiles-candidate-number">
                        {index + 1}.
                      </span>
                      <code>{smiles}</code>
                      {compared !== undefined ? (
                        <SmilesRelations
                          identity={compared.identity}
                          relations={compared.relations}
                        />
                      ) : null}
                    </button>
                  </li>;
                })}
              </ol>
              <div className="smiles-candidate-notes">
                {candidates.truncated ? (
                  <p className="message-hint">
                    More candidates were detected but are not listed.
                  </p>
                ) : null}
                {currentComparison === undefined ||
                currentComparison.status === "loading" ? (
                  <p className="message-hint" role="status">
                    Comparing candidate structures.
                  </p>
                ) : currentComparison.status === "unavailable" ? (
                  <p className="message-warning" role="status">
                    Structure comparison is unavailable.
                  </p>
                ) : currentComparison.occurrences.some(
                  ({ relations }) => hasEarlierRelation(relations)
                ) ? (
                  <p className="smiles-comparison-legend">
                    <span><b>≡</b> {SAME_STRUCTURE_DESCRIPTION}</span>
                    <span><b>≈</b> {SAME_WITHOUT_STEREO_DESCRIPTION}</span>
                  </p>
                ) : null}
              </div>
            </section>
            {selected === undefined ? (
              <section
                className="molecule-depiction molecule-depiction-placeholder"
                aria-labelledby={emptyDepictionHeadingId}
              >
                <h6 id={emptyDepictionHeadingId}>Molecular structure</h6>
                <p className="message-hint">Select a candidate to depict it.</p>
              </section>
            ) : (
              <MoleculeStructure
                key={`${selectedIndex}:${selected}`}
                smiles={selected}
              />
            )}
          </div>
        </>
      )}
    </section>
  );
}

function hasEarlierRelation(relations: EarlierSmilesRelations): boolean {
  return relations.sameStructure.length > 0 ||
    relations.sameWithoutStereo.length > 0;
}

function SmilesRelations({
  identity,
  relations
}: {
  identity: CanonicalSmilesIdentity | undefined;
  relations: EarlierSmilesRelations;
}) {
  if (identity === undefined) {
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
  compared: ComparedSmilesOccurrence | undefined
): string {
  const parts = [`${ordinal}.`, smiles];
  if (compared?.identity === undefined) {
    if (compared !== undefined) parts.push("Not compared");
    return parts.join(" ");
  }
  if (compared.relations.sameStructure.length > 0) {
    parts.push(
      `Browser comparison: ${SAME_STRUCTURE_DESCRIPTION}: ${formatOrdinalReferences(
        compared.relations.sameStructure
      )}`
    );
  }
  if (compared.relations.sameWithoutStereo.length > 0) {
    parts.push(
      `Browser comparison: ${SAME_WITHOUT_STEREO_DESCRIPTION}: ${formatOrdinalReferences(
        compared.relations.sameWithoutStereo
      )}`
    );
  }
  return parts.join(" ");
}

function formatOrdinalReferences(ordinals: readonly number[]): string {
  return ordinals.map((ordinal) => `#${ordinal}`).join(", ");
}

type DepictionState =
  | Readonly<{ status: "loading" }>
  | Readonly<{ status: "visible" }>
  | Readonly<{ status: "too-large" }>
  | Readonly<{ status: "candidate-error" }>
  | Readonly<{ status: "renderer-error" }>;

function MoleculeStructure({ smiles }: { smiles: string }) {
  const svgRef = useRef<SVGSVGElement>(null);
  const labelId = useId();
  const [state, setState] = useState<DepictionState>({ status: "loading" });

  useEffect(() => {
    const target = svgRef.current;
    if (target === null) return;
    let active = true;

    async function render(target: SVGSVGElement): Promise<void> {
      let depiction: typeof import("./smiles-depiction-runtime");
      try {
        depiction = await import("./smiles-depiction-runtime");
      } catch {
        if (active) setState({ status: "renderer-error" });
        return;
      }
      if (!active) return;
      try {
        const outcome = depiction.depictSmiles(smiles, target);
        if (active) {
          setState({ status: outcome === "drawn" ? "visible" : "too-large" });
        }
      } catch {
        target.replaceChildren();
        if (active) setState({ status: "candidate-error" });
      }
    }

    void render(target);
    return () => {
      active = false;
    };
  }, [smiles]);

  return (
    <section className="molecule-depiction" aria-labelledby={labelId}>
      <h6 id={labelId}>Molecular structure</h6>
      <code>{smiles}</code>
      <svg
        ref={svgRef}
        role="img"
        aria-labelledby={labelId}
        aria-busy={state.status === "loading"}
        aria-hidden={state.status !== "visible"}
      />
      {state.status === "loading" ? (
        <p role="status">Drawing structure.</p>
      ) : state.status === "too-large" ? (
        <p className="message-warning" role="status">
          This candidate is too large to depict safely in the browser.
        </p>
      ) : state.status === "candidate-error" ? (
        <p className="message-warning" role="status">
          The molecule renderer could not interpret this candidate.
        </p>
      ) : state.status === "renderer-error" ? (
        <p className="message-error" role="alert">
          The molecule renderer could not be loaded.
        </p>
      ) : null}
    </section>
  );
}
