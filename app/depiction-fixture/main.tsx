import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { MoleculeStructure } from "../src/features/workspace/result-presentation/MoleculeStructure";
import "../src/styles/app.css";

const smiles = new URLSearchParams(window.location.search).get("smiles");
if (smiles === null) throw new Error("Missing smiles query parameter");

const rootElement = document.getElementById("root");
if (rootElement === null) throw new Error("Missing #root element");

createRoot(rootElement).render(
  <StrictMode>
    <div className="app-page">
      <main className="app-shell">
        <div className="diagnostic-panel">
          <MoleculeStructure smiles={smiles} />
        </div>
      </main>
    </div>
  </StrictMode>
);
