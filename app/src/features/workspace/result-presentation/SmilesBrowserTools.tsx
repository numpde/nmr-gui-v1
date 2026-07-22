import { useEffect, useId, useMemo, useRef, useState } from "react";

import {
  relateEarlierSmiles,
  type EarlierSmilesRelations
} from "./smiles-comparison";
import type { CanonicalizedSmiles } from "./smiles-canonicalization";
import {
  findSmilesLikeCandidates,
  type SmilesLikeCandidates
} from "./smiles-like";

type PreparedSmilesOccurrence = Readonly<{
  canonicalized: CanonicalizedSmiles | undefined;
  relations: EarlierSmilesRelations;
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
  "Browser parser match, including specified stereochemistry";
const SAME_WITHOUT_STEREO_DESCRIPTION =
  "Browser parser match when stereochemistry is ignored";

export function SmilesBrowserTools({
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
  const [preparation, setPreparation] = useState<PreparationState>();
  const selectedIndex = selection !== undefined && selection.source === candidates
    ? selection.index
    : undefined;
  const selected = selectedIndex === undefined
    ? undefined
    : candidates?.values[selectedIndex];
  const currentPreparation = preparation?.source === candidates
    ? preparation
    : undefined;
  const selectedCanonicalized = selectedIndex !== undefined &&
    currentPreparation?.status === "ready"
    ? currentPreparation.occurrences[selectedIndex]?.canonicalized
    : undefined;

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
        const occurrences = relateEarlierSmiles(canonicalized).map(
          (relations, index) => Object.freeze({
            canonicalized: canonicalized[index],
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
          <p>
            SMILES-like text detected. These comparisons and drawings are
            generated in this browser; they do not validate the chemistry or
            the result.
          </p>
          <div className="smiles-postprocessing-layout">
            <section
              className="smiles-candidate-pane"
              aria-labelledby={candidateHeadingId}
            >
              <h5 id={candidateHeadingId}>SMILES-like text</h5>
              <ol
                className="smiles-candidate-list"
                aria-labelledby={candidateHeadingId}
              >
                {candidates.values.map((smiles, index) => {
                  const compared = currentPreparation?.status === "ready"
                    ? currentPreparation.occurrences[index]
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
                          canonicalized={compared.canonicalized}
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
                ) : currentPreparation.occurrences.some(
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
              <MoleculePreviewMessage
                headingId={emptyDepictionHeadingId}
                message="Select a candidate to draw it."
              />
            ) : selectedCanonicalized !== undefined ? (
              <MoleculeStructure
                key={`${selectedIndex}:${selected}`}
                smiles={selectedCanonicalized.smiles}
              />
            ) : currentPreparation?.status === "ready" ? (
              <MoleculePreviewMessage
                headingId={emptyDepictionHeadingId}
                message="This candidate could not be prepared for drawing."
                tone="warning"
              />
            ) : currentPreparation?.status === "unavailable" ? (
              <MoleculePreviewMessage
                headingId={emptyDepictionHeadingId}
                message="The browser chemistry tools are unavailable."
                tone="warning"
              />
            ) : (
              <MoleculePreviewLoading
                headingId={emptyDepictionHeadingId}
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

type DepictionState =
  | Readonly<{ status: "loading" }>
  | Readonly<{ status: "visible" }>
  | Readonly<{ status: "too-large" }>
  | Readonly<{ status: "parser-rejected" }>
  | Readonly<{ status: "renderer-error" }>;

function MoleculeLoadingIndicator({ label }: { label: string }) {
  return (
    <div
      className="molecule-loading-indicator"
      role="status"
      aria-label={label}
    >
      <span aria-hidden="true">⌛︎</span>
    </div>
  );
}

function MoleculePreviewLoading({ headingId }: { headingId: string }) {
  return (
    <section
      className="molecule-depiction molecule-depiction-placeholder"
      aria-labelledby={headingId}
    >
      <h5 id={headingId}>Structure preview</h5>
      <MoleculeLoadingIndicator label="Preparing structure" />
    </section>
  );
}

function MoleculePreviewMessage({
  headingId,
  message,
  tone = "hint"
}: {
  headingId: string;
  message: string;
  tone?: "hint" | "warning";
}) {
  return (
    <section
      className="molecule-depiction molecule-depiction-placeholder"
      aria-labelledby={headingId}
    >
      <h5 id={headingId}>Structure preview</h5>
      <p className={`message-${tone}`}>{message}</p>
    </section>
  );
}

function MoleculeStructure({ smiles }: { smiles: string }) {
  const depictionRef = useRef<SVGSVGElement>(null);
  const labelId = useId();
  const [state, setState] = useState<DepictionState>({ status: "loading" });

  useEffect(() => {
    const target = depictionRef.current;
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
          setState({ status: outcome === "drawn" ? "visible" : outcome });
        }
      } catch {
        target.replaceChildren();
        if (active) setState({ status: "renderer-error" });
      }
    }

    void render(target);
    return () => {
      active = false;
    };
  }, [smiles]);

  return (
    <section className="molecule-depiction" aria-labelledby={labelId}>
      <h5 id={labelId}>Structure preview</h5>
      <code>{smiles}</code>
      {state.status === "loading" || state.status === "visible" ? (
        <div className="molecule-depiction-graphic">
          <svg
            ref={depictionRef}
            role="img"
            aria-labelledby={labelId}
            aria-busy={state.status === "loading"}
          />
          {state.status === "loading" ? (
            <MoleculeLoadingIndicator label="Drawing structure" />
          ) : null}
        </div>
      ) : null}
      {state.status === "too-large" ? (
        <p className="message-warning" role="status">
          This candidate is too large to depict safely in the browser.
        </p>
      ) : state.status === "parser-rejected" ? (
        <p className="message-warning" role="status">
          The browser parser could not interpret this candidate.
        </p>
      ) : state.status === "renderer-error" ? (
        <p className="message-error" role="alert">
          The structure preview could not be loaded.
        </p>
      ) : null}
    </section>
  );
}
