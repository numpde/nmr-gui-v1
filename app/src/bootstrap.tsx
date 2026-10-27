import type { CredentialInvitation } from "./features/workspace/credential-invitation";
import { StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";

import { App } from "./App";
import { readRuntimeConfig, type RuntimeConfig } from "./config/runtime-config";
import type { WorkspacePorts } from "./features/workspace/workspace-ports";

function applicationContent(workspacePorts: WorkspacePorts, invitation?: CredentialInvitation) {
  let runtimeConfig: RuntimeConfig;
  try {
    runtimeConfig = readRuntimeConfig();
  } catch (error) {
    console.error(
      "Workspace runtime configuration is missing or invalid:",
      error instanceof Error ? error.message : "validation threw a non-Error value"
    );

    /** @messageContext Runtime configuration prevents constructing a workspace. */
    const failureLabel = "Workspace unavailable";

    return (
      <div className="app-page">
        <main className="app-shell" aria-labelledby="app-title">
          <h1 id="app-title">{failureLabel}</h1>
          <p role="alert">
            Runtime configuration is missing or invalid. Contact the application operator.
          </p>
        </main>
      </div>
    );
  }

  return (
    <StrictMode>
      <App runtimeConfig={runtimeConfig} workspacePorts={workspacePorts} invitation={invitation} />
    </StrictMode>
  );
}

export function mountApplication(
  rootElement: HTMLElement,
  workspacePorts: WorkspacePorts,
  invitation?: CredentialInvitation
): Root {
  const root = createRoot(rootElement);
  root.render(applicationContent(workspacePorts, invitation));
  return root;
}
