import { StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";

import {
  readRuntimeConfig,
  type ApiRuntimeConfig
} from "./config/runtime-config";
import { ColumnWorkspaceView } from "./features/workspace/ColumnWorkspace";
import { Workspace } from "./features/workspace/Workspace";
import { WorkspaceRecoveryBoundary } from "./features/workspace/WorkspaceRecoveryBoundary";
import type { WorkspacePorts } from "./features/workspace/workspace-ports";

const MINIMUM_REFRESH_DURATION_MS = 300;

export function mountColumnWorkspace(
  rootElement: HTMLElement,
  workspacePorts: WorkspacePorts
): Root {
  document.title = "Workspace";
  const runtimeConfig = readRuntimeConfig();
  const root = createRoot(rootElement);
  root.render(
    <StrictMode>
      <ColumnWorkspaceApplication
        runtimeConfig={runtimeConfig}
        workspacePorts={workspacePorts}
      />
    </StrictMode>
  );
  return root;
}

export function ColumnWorkspaceApplication({
  runtimeConfig,
  workspacePorts
}: Readonly<{
  runtimeConfig: ApiRuntimeConfig;
  workspacePorts: WorkspacePorts;
}>) {
  return (
    <div className="column-workspace-root">
      <WorkspaceRecoveryBoundary label="Workspace">
        <Workspace
          automaticallyReadCreatedJob
          importedCredentialRetention="remember"
          minimumReadDurationMs={MINIMUM_REFRESH_DURATION_MS}
          outcomeReporting="notifications"
          retainCreatedJobs
          restoreNavigationByCredential
          runtimeConfig={runtimeConfig}
          workspacePorts={workspacePorts}
          view={ColumnWorkspaceView}
        />
      </WorkspaceRecoveryBoundary>
    </div>
  );
}
