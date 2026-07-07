import "./styles/app.css";

import type { RuntimeConfig } from "./config/runtime-config";
import { AuthDiagnostic } from "./features/auth-diagnostic/AuthDiagnostic";

type AppProps = {
  runtimeConfig: RuntimeConfig;
};

export function App({ runtimeConfig }: AppProps) {
  return (
    <main className="app-shell">
      <AuthDiagnostic runtimeConfig={runtimeConfig} />
    </main>
  );
}
