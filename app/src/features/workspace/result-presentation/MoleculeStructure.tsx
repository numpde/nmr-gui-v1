import { useEffect, useRef, useState } from "react";

import { CopyValueButton } from "../../../ui/CopyValueButton";
import { loadSmilesDepictionFont } from "./smiles-depiction-font";

type DepictionState =
  | Readonly<{ status: "loading" }>
  | Readonly<{ status: "visible" }>
  | Readonly<{ status: "too-large" }>
  | Readonly<{ status: "parser-rejected" }>
  | Readonly<{ status: "renderer-error" }>;

export function MoleculeLoadingIndicator({ label }: { label: string }) {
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

export function MoleculeStructure({
  smiles,
  formula
}: {
  smiles: string;
  formula?: string | undefined;
}) {
  return <RenderedMoleculeStructure key={smiles} smiles={smiles} formula={formula} />;
}

const CANONICAL_SMILES_EXPLANATION =
  "Canonical SMILES according to OpenChemLib.js";

function RenderedMoleculeStructure({
  smiles,
  formula
}: {
  smiles: string;
  formula?: string | undefined;
}) {
  const depictionRef = useRef<SVGSVGElement>(null);
  const [state, setState] = useState<DepictionState>({ status: "loading" });

  useEffect(() => {
    const target = depictionRef.current;
    if (target === null) return;
    let active = true;

    async function render(target: SVGSVGElement): Promise<void> {
      let depiction: typeof import("./smiles-depiction-runtime");
      try {
        [depiction] = await Promise.all([
          import("./smiles-depiction-runtime"),
          loadSmilesDepictionFont()
        ]);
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
    <section className="molecule-depiction" aria-label="Structure preview">
      <div className="molecule-depiction-smiles-row">
        <span className="molecule-depiction-smiles-value">
          <code title={smiles}>{smiles}</code>
          <CopyValueButton
            value={smiles}
            label="canonical SMILES"
            compact
          />
        </span>
        <span
          className="molecule-depiction-smiles-info"
          role="img"
          aria-label={CANONICAL_SMILES_EXPLANATION}
          title={CANONICAL_SMILES_EXPLANATION}
        >
          ⓘ
        </span>
        {formula === undefined ? null : (
          <span
            className="molecule-depiction-formula"
            title={`Molecular formula ${formula}`}
          >
            <ChemicalFormula formula={formula} />
          </span>
        )}
      </div>
      {state.status === "loading" || state.status === "visible" ? (
        <div className="molecule-depiction-graphic">
          <svg
            ref={depictionRef}
            role="img"
            aria-label="Structure preview"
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

export function ChemicalFormula({ formula }: { formula: string }) {
  const parts: JSX.Element[] = [];
  const atomPattern = /([A-Z][a-z]?)(\d*)/gu;
  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = atomPattern.exec(formula)) !== null) {
    if (match.index > cursor) {
      parts.push(<span key={`text-${cursor}`}>{formula.slice(cursor, match.index)}</span>);
    }
    parts.push(
      <span key={`atom-${match.index}`}>
        {match[1]}
        {match[2] === "" ? null : <sub>{match[2]}</sub>}
      </span>
    );
    cursor = match.index + match[0].length;
  }
  if (cursor < formula.length) {
    parts.push(<span key={`text-${cursor}`}>{formula.slice(cursor)}</span>);
  }
  return <code aria-label={`Molecular formula ${formula}`}>{parts}</code>;
}
