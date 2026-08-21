import { StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";

import { readRuntimeConfig } from "./config/runtime-config";
import { ColumnWorkspaceView } from "./features/workspace/ColumnWorkspace";
import { Workspace } from "./features/workspace/Workspace";
import type { WorkspacePorts } from "./features/workspace/workspace-ports";
import { FeatureErrorBoundary } from "./ui/FeatureErrorBoundary";

export function mountColumnWorkspace(
  rootElement: HTMLElement,
  workspacePorts: WorkspacePorts
): Root {
  document.title = "Workspace";
  const runtimeConfig = readRuntimeConfig();
  const root = createRoot(rootElement);
  root.render(
    <StrictMode>
      <FeatureErrorBoundary
        failureMessage="Workspace state and unfinished recovery information were cleared. An API request may still have taken effect. Check the current API state before repeating an action."
        label="Workspace"
        retryLabel="Restart workspace"
      >
        <Workspace
          runtimeConfig={runtimeConfig}
          workspacePorts={workspacePorts}
          view={ColumnWorkspaceView}
        />
      </FeatureErrorBoundary>
    </StrictMode>
  );
  return root;
}
