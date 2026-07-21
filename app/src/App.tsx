import "./styles/app.css";

import type { RuntimeConfig } from "./config/runtime-config";
import { NmrWorkspace } from "./features/workspace/NmrWorkspace";

type AppProps = {
  runtimeConfig: RuntimeConfig;
};

export function App({ runtimeConfig }: AppProps) {
  return (
    <div className="app-page">
      <main className="app-shell">
        <NmrWorkspace runtimeConfig={runtimeConfig} />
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
