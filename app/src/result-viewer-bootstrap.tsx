import { StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";

import { readRuntimeConfig } from "./config/runtime-config";
import { GuiUpdateProvider } from "./ui/GuiUpdateNotice";
import { ResultViewer } from "./features/result-viewer/ResultViewer";
import type { ResultViewerPorts } from "./features/result-viewer/result-viewer-loader";
import type { ResultViewerRoute } from "./features/result-viewer/result-viewer-route";
import { FeatureErrorBoundary } from "./ui/FeatureErrorBoundary";

export function mountResultViewer(
  rootElement: HTMLElement,
  ports: ResultViewerPorts,
  route: ResultViewerRoute
): Root {
  document.title = "Result";
  const runtimeConfig = readRuntimeConfig();
  const root = createRoot(rootElement);
  root.render(
    <StrictMode>
      <FeatureErrorBoundary label="Result viewer">
      <GuiUpdateProvider runtimeConfig={runtimeConfig}>
        <ResultViewer
          route={route}
          runtimeConfig={runtimeConfig}
          ports={ports}
        />
      </GuiUpdateProvider>
      </FeatureErrorBoundary>
    </StrictMode>
  );
  return root;
}
