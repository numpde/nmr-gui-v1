import { StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";

import { readRuntimeConfig } from "./config/runtime-config";
import { ResultViewer } from "./features/result-viewer/ResultViewer";
import type { ResultViewerPorts } from "./features/result-viewer/result-viewer-loader";
import type { ResultViewerRoute } from "./features/result-viewer/result-viewer-route";
import type { WorkspacePorts } from "./features/workspace/workspace-ports";
import { createSignedRequestPreparer } from "./features/workspace/signed-request-preparation";

export function mountResultViewer(
  rootElement: HTMLElement,
  workspacePorts: WorkspacePorts,
  route: ResultViewerRoute
): Root {
  document.title = "Result";
  const ports: ResultViewerPorts = {
    rememberedSigningCredentialStore:
      workspacePorts.rememberedSigningCredentialStore,
    runJobRead: workspacePorts.runJobRead,
    runJobAnalysisResultRead: workspacePorts.runJobAnalysisResultRead,
    signedRequestPreparer: createSignedRequestPreparer(workspacePorts)
  };
  const root = createRoot(rootElement);
  root.render(
    <StrictMode>
      <ResultViewer
        route={route}
        runtimeConfig={readRuntimeConfig()}
        ports={ports}
      />
    </StrictMode>
  );
  return root;
}
