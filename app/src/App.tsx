import "./styles/app.css";

import type { RuntimeConfig } from "./config/runtime-config";
import { NmrWorkspace } from "./features/workspace/NmrWorkspace";
import type { WorkspacePorts } from "./features/workspace/workspace-ports";
import { FeatureErrorBoundary } from "./ui/FeatureErrorBoundary";

type AppProps = {
  runtimeConfig: RuntimeConfig;
  workspacePorts: WorkspacePorts;
};

export function App({ runtimeConfig, workspacePorts }: AppProps) {
  return (
    <div className="app-page">
      <main className="app-shell" aria-labelledby="app-title">
        <h1 id="app-title" className="app-title">Molecular debugger</h1>
        {/* This last-resort boundary owns failures in the workspace state owner. */}
        <FeatureErrorBoundary
          failureMessage="Workspace state and tab-local recovery were discarded. If a mutation was in flight, its outcome may be unconfirmed. Inspect current API state before repeating it."
          label="Molecular debugger"
          retryLabel="Restart workspace"
        >
          <NmrWorkspace
            runtimeConfig={runtimeConfig}
            workspacePorts={workspacePorts}
          />
        </FeatureErrorBoundary>
      </main>
      <footer className="app-footer" aria-label="Build information">
        {runtimeConfig.sourceCommit === null ? (
          "Development build"
        ) : (
          <>
            Commit <code>{runtimeConfig.sourceCommit}</code>
          </>
        )}
      </footer>
    </div>
  );
}
