import "./styles/app.css";

import type { RuntimeConfig } from "./config/runtime-config";
import { NmrWorkspace } from "./features/workspace/NmrWorkspace";
import type { WorkspacePorts } from "./features/workspace/workspace-ports";
import { FeatureErrorBoundary } from "./ui/FeatureErrorBoundary";
import ThemeToggle from "./ui/ThemeToggle";

type AppProps = {
  runtimeConfig: RuntimeConfig;
  workspacePorts: WorkspacePorts;
};

export function App({ runtimeConfig, workspacePorts }: AppProps) {
  const shortCommit = runtimeConfig.sourceCommit === null
    ? null
    : runtimeConfig.sourceCommit.slice(0, 7);
  return (
    <div className="app-page">
      <main className="app-shell" aria-labelledby="app-title">
        <header className="app-header">
          <h1 id="app-title" className="app-title">
            Molecular debugger
          </h1>
          <ThemeToggle />
        </header>
        {/* This last-resort boundary owns failures in the workspace state owner. */}
        <FeatureErrorBoundary
          failureMessage="Workspace state and unfinished recovery information were cleared. An API request may still have taken effect. Check the current API state before repeating an action."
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
        {shortCommit === null ? (
          "Development build"
        ) : (
          <>
            Commit <code>{shortCommit}</code>
          </>
        )}
      </footer>
    </div>
  );
}
