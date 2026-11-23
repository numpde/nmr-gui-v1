import type { CredentialInvitation } from "./features/workspace/credential-invitation";
import { StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";

import {
  readRuntimeConfig,
  type ApiRuntimeConfig
} from "./config/runtime-config";
import { GuiUpdateProvider } from "./ui/GuiUpdateNotice";
import { ColumnWorkspaceView } from "./features/workspace/ColumnWorkspace";
import { Workspace } from "./features/workspace/Workspace";
import { WorkspaceRecoveryBoundary } from "./features/workspace/WorkspaceRecoveryBoundary";
import type { WorkspacePorts } from "./features/workspace/workspace-ports";
import { APPLICATION_LABELS } from "./ui/application-presentation";

const MINIMUM_REFRESH_DURATION_MS = 300;

export function mountColumnWorkspace(
  rootElement: HTMLElement,
  workspacePorts: WorkspacePorts,
  invitation?: CredentialInvitation
): Root {
  document.title = "Molecular debugger | NMR workspace";
  const runtimeConfig = readRuntimeConfig();
  const root = createRoot(rootElement);
  root.render(
    <StrictMode>
      <WorkspaceRecoveryBoundary label={APPLICATION_LABELS.workspace}>
      <GuiUpdateProvider runtimeConfig={runtimeConfig}>
        <ColumnWorkspaceApplication
          runtimeConfig={runtimeConfig}
          workspacePorts={workspacePorts}
          invitation={invitation}
        />
      </GuiUpdateProvider>
      </WorkspaceRecoveryBoundary>
    </StrictMode>
  );
  return root;
}

export function ColumnWorkspaceApplication({
  runtimeConfig,
  workspacePorts,
  invitation
}: Readonly<{
  runtimeConfig: ApiRuntimeConfig;
  workspacePorts: WorkspacePorts;
  invitation?: CredentialInvitation | undefined;
}>) {
  return (
    <div className="column-workspace-root">
      <WorkspaceRecoveryBoundary label={APPLICATION_LABELS.workspace}>
        <Workspace
          invitation={invitation}
          minimumReadDurationMs={MINIMUM_REFRESH_DURATION_MS}
          runtimeConfig={runtimeConfig}
          workspacePorts={workspacePorts}
          view={ColumnWorkspaceView}
        />
      </WorkspaceRecoveryBoundary>
    </div>
  );
}
