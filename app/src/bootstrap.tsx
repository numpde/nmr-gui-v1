import { StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";

import { App } from "./App";
import { readRuntimeConfig, type RuntimeConfig } from "./config/runtime-config";
import type { WorkspacePorts } from "./features/workspace/workspace-ports";
import { initTheme } from "./ui/theme";

initTheme();

function applicationContent(workspacePorts: WorkspacePorts) {
  let runtimeConfig: RuntimeConfig;
  try {
    runtimeConfig = readRuntimeConfig();
  } catch (error) {
    console.error(
      "NMR GUI runtime configuration is missing or invalid:",
      error instanceof Error ? error.message : "validation threw a non-Error value"
    );

    return (
      <div className="app-page">
        <main className="app-shell" aria-labelledby="app-title">
          <h1 id="app-title">Molecular debugger unavailable</h1>
          <p role="alert">
            Runtime configuration is missing or invalid. Contact the application operator.
          </p>
        </main>
      </div>
    );
  }

  return (
    <StrictMode>
      <App runtimeConfig={runtimeConfig} workspacePorts={workspacePorts} />
    </StrictMode>
  );
}

export function mountApplication(
  rootElement: HTMLElement,
  workspacePorts: WorkspacePorts
): Root {
  const root = createRoot(rootElement);
  root.render(applicationContent(workspacePorts));
  return root;
}
