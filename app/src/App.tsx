import "./styles/app.css";

import type { RuntimeConfig } from "./config/runtime-config";
import { NmrWorkspace } from "./features/workspace/NmrWorkspace";
import type { WorkspacePorts } from "./features/workspace/workspace-ports";

type AppProps = {
  runtimeConfig: RuntimeConfig;
  workspacePorts: WorkspacePorts;
};

export function App({ runtimeConfig, workspacePorts }: AppProps) {
  return (
    <div className="app-page">
      <main className="app-shell">
        <NmrWorkspace
          runtimeConfig={runtimeConfig}
          workspacePorts={workspacePorts}
        />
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
