import { StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";

import { readRuntimeConfig } from "./config/runtime-config";
import { ResultViewer } from "./features/result-viewer/ResultViewer";
import type { ResultViewerRoute } from "./features/result-viewer/result-viewer-route";
import type { WorkspacePorts } from "./features/workspace/workspace-ports";

export function mountResultViewer(
  rootElement: HTMLElement,
  workspacePorts: WorkspacePorts,
  route: ResultViewerRoute
): Root {
  document.title = "Result";
  const root = createRoot(rootElement);
  root.render(
    <StrictMode>
      <ResultViewer
        route={route}
        runtimeConfig={readRuntimeConfig()}
        ports={workspacePorts}
      />
    </StrictMode>
  );
  return root;
}
