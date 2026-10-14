import type { CredentialInvitation } from "./features/workspace/credential-invitation";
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
  invitation?: CredentialInvitation | undefined;
};

export function App({ runtimeConfig, workspacePorts, invitation }: AppProps) {
  return (
    <PanelWorkspace sourceCommit={runtimeConfig.sourceCommit} apiOrigin={runtimeConfig.nmrApiOrigin}>
      <WorkspaceRecoveryBoundary label="Workspace A">
        <Workspace
          invitation={invitation}
          importedCredentialRetention="session-only"
          runtimeConfig={runtimeConfig}
          workspacePorts={workspacePorts}
          view={PanelWorkspaceView}
        />
      </WorkspaceRecoveryBoundary>
    </PanelWorkspace>
  );
}
