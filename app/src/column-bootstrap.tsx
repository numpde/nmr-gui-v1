import { StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";

import { readRuntimeConfig } from "./config/runtime-config";
import { ColumnWorkspaceView } from "./features/workspace/ColumnWorkspace";
import { Workspace } from "./features/workspace/Workspace";
import { WorkspaceRecoveryBoundary } from "./features/workspace/WorkspaceRecoveryBoundary";
import type { WorkspacePorts } from "./features/workspace/workspace-ports";

export function mountColumnWorkspace(
  rootElement: HTMLElement,
  workspacePorts: WorkspacePorts
): Root {
  document.title = "Workspace";
  const runtimeConfig = readRuntimeConfig();
  const root = createRoot(rootElement);
  root.render(
    <StrictMode>
      <WorkspaceRecoveryBoundary label="Workspace">
        <Workspace
          runtimeConfig={runtimeConfig}
          workspacePorts={workspacePorts}
          view={ColumnWorkspaceView}
        />
      </WorkspaceRecoveryBoundary>
    </StrictMode>
  );
  return root;
}
