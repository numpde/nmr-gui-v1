import { useEffect, useId, useMemo, useRef, useState } from "react";

import { findSmilesLikeCandidates } from "./smiles-like";

export function SmilesPostprocessing({
  text
}: {
  text: string | undefined;
}) {
  const headingId = useId();
  const candidates = useMemo(
    () => text === undefined ? undefined : findSmilesLikeCandidates(text),
    [text]
  );
  const [selected, setSelected] = useState<string>();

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
            Possible SMILES found in the result. Detection and depictions are
            deliberately permissive, not chemical validation.
          </p>
          <ul className="smiles-candidate-list" aria-label="Possible SMILES">
            {candidates.values.map((smiles) => (
              <li key={smiles}>
                <button
                  type="button"
                  aria-pressed={selected === smiles}
                  onClick={() => setSelected(smiles)}
                >
                  <code>{smiles}</code>
                </button>
              </li>
            ))}
          </ul>
          {candidates.truncated ? (
            <p className="message-hint">
              More candidates were detected but are not listed.
            </p>
          ) : null}
          {selected === undefined ? (
            <p className="message-hint">Select a candidate to depict it.</p>
          ) : (
            <MoleculeStructure key={selected} smiles={selected} />
          )}
        </>
      )}
    </section>
  );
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
