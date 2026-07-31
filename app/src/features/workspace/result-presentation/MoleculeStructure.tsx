import { useEffect, useRef, useState } from "react";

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

export function MoleculeStructure({ smiles }: { smiles: string }) {
  return <RenderedMoleculeStructure key={smiles} smiles={smiles} />;
}

const CANONICAL_SMILES_EXPLANATION =
  "Canonical SMILES according to OpenChemLib.js";

function RenderedMoleculeStructure({ smiles }: { smiles: string }) {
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
        <code>{smiles}</code>
        <span
          className="molecule-depiction-smiles-info"
          role="img"
          aria-label={CANONICAL_SMILES_EXPLANATION}
          title={CANONICAL_SMILES_EXPLANATION}
        >
          ⓘ
        </span>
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
