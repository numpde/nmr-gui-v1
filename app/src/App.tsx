import type { RuntimeConfig } from "./config/runtime-config";
import {
  PanelWorkspace,
  PanelWorkspaceView
} from "./features/workspace/PanelWorkspace";
import { Workspace } from "./features/workspace/Workspace";
import { WorkspaceRecoveryBoundary } from "./features/workspace/WorkspaceRecoveryBoundary";
import type { WorkspacePorts } from "./features/workspace/workspace-ports";

type AppProps = {
  runtimeConfig: RuntimeConfig;
  workspacePorts: WorkspacePorts;
};

export function App({ runtimeConfig, workspacePorts }: AppProps) {
  return (
    <PanelWorkspace sourceCommit={runtimeConfig.sourceCommit} apiOrigin={runtimeConfig.nmrApiOrigin}>
      <WorkspaceRecoveryBoundary label="Workspace A">
        <Workspace
          importedCredentialRetention="session-only"
          runtimeConfig={runtimeConfig}
          workspacePorts={workspacePorts}
          view={PanelWorkspaceView}
        />
      </WorkspaceRecoveryBoundary>
    </PanelWorkspace>
  );
}
