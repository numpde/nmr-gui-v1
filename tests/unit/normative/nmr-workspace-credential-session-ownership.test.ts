import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workspaceSource = readFileSync(
  new URL(
    "../../../src/features/workspace/NmrWorkspace.tsx",
    import.meta.url
  ),
  "utf8"
);
const importRuntimeSource = readFileSync(
  new URL(
    "../../../src/features/workspace/credential-import-runtime.ts",
    import.meta.url
  ),
  "utf8"
);

describe("NmrWorkspace credential-session ownership", () => {
  it("keeps credential identity and import authority behind one controller", () => {
    expect(workspaceSource).toContain("useCredentialSessionController");
    expect(workspaceSource).toContain("credentialSessionRequestScope(");
    expect(workspaceSource).toContain(
      "credentialSessionController.requestScope("
    );
    for (const obsolete of [
      "type ApiSigningCredential",
      "reviseCredentialContext",
      "publishCredentialImport",
      "importGeneration",
      "function admitApiSigningCredential",
      "function credentialImportDraftForSubmission"
    ]) {
      expect(workspaceSource).not.toContain(obsolete);
    }
    expect(workspaceSource).not.toContain(
      "usePublishedState<CredentialImportWorkflow>"
    );
    expect(workspaceSource).not.toContain(
      "credential: null as ApiSigningCredential"
    );

    expect(workspaceSource).toContain("createCredentialImportRuntime");
    expect(workspaceSource).not.toContain(
      "credentialSessionController.beginImport("
    );
    expect(importRuntimeSource).toContain("controller.beginImport(");
  });
});
