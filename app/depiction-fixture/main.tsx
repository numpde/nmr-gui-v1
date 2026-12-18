import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { NotificationQueue } from "../src/ui/NotificationQueue";
import { HelpNotificationContext, useNotificationQueue } from "../src/ui/use-notification-queue";

import { MoleculeStructure } from "../src/features/workspace/result-presentation/MoleculeStructure";
import { SmilesBrowserTools } from "../src/features/workspace/result-presentation/SmilesBrowserTools";
import "../src/styles/base.css";
import "../src/features/workspace/result-presentation/result-presentation.css";

const parameters = new URLSearchParams(window.location.search);
const smiles = parameters.get("smiles");
const candidateText = parameters.get("candidateText");
if (smiles === null && candidateText === null) {
  throw new Error("Missing smiles or candidateText query parameter");
}

const rootElement = document.getElementById("root");
if (rootElement === null) throw new Error("Missing #root element");

createRoot(rootElement).render(
  <StrictMode><DepictionFixture /></StrictMode>
);

function DepictionFixture() {
  const notices = useNotificationQueue();
  return <HelpNotificationContext.Provider value={notices.showHelp}>
    <div>
      {/* Keep reference geometry independent of the workspace presentation. */}
      <main tabIndex={-1} style={{ display: "grid", alignContent: "start", maxWidth: 1104, margin: "0 auto", padding: 32 }}>
        {candidateText === null
          ? <MoleculeStructure smiles={smiles!} />
          : <SmilesBrowserTools text={candidateText} headingLevel={2} />}
      </main>
    </div>
    <NotificationQueue queue={notices.queue} dismiss={notices.dismiss}
      restorePageFocus={() => document.querySelector<HTMLElement>("main")?.focus()} />
  </HelpNotificationContext.Provider>;
}
