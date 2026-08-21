import type { RuntimeConfig } from "./config/runtime-config";
import {
  PanelWorkspace,
  PanelWorkspaceView
} from "./features/workspace/PanelWorkspace";
import { Workspace } from "./features/workspace/Workspace";
import type { WorkspacePorts } from "./features/workspace/workspace-ports";
import { FeatureErrorBoundary } from "./ui/FeatureErrorBoundary";

type AppProps = {
  runtimeConfig: RuntimeConfig;
  workspacePorts: WorkspacePorts;
};

export function App({ runtimeConfig, workspacePorts }: AppProps) {
  return (
    <PanelWorkspace sourceCommit={runtimeConfig.sourceCommit}>
      {/* This last-resort boundary owns failures in the workspace state owner. */}
      <FeatureErrorBoundary
        failureMessage="Workspace state and unfinished recovery information were cleared. An API request may still have taken effect. Check the current API state before repeating an action."
        label="Workspace A"
        retryLabel="Restart workspace"
      >
        <Workspace
          runtimeConfig={runtimeConfig}
          workspacePorts={workspacePorts}
          view={PanelWorkspaceView}
        />
      </FeatureErrorBoundary>
    </PanelWorkspace>
  );
}
