import "./styles/app.css";

import type { RuntimeConfig } from "./config/runtime-config";
import { NmrWorkspace } from "./features/workspace/NmrWorkspace";

type AppProps = {
  runtimeConfig: RuntimeConfig;
};

export function App({ runtimeConfig }: AppProps) {
  return (
    <main className="app-shell">
      <NmrWorkspace runtimeConfig={runtimeConfig} />
    </main>
  );
}
