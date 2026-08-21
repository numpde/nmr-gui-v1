import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workspaceSource = readFileSync(
  new URL(
    "../../../src/features/workspace/Workspace.tsx",
    import.meta.url
  ),
  "utf8"
);
const panelWorkspaceSource = readFileSync(
  new URL(
    "../../../src/features/workspace/PanelWorkspace.tsx",
    import.meta.url
  ),
  "utf8"
);

describe("Workspace Signing presentation ownership", () => {
  it("keeps orchestration while delegating Signing and authentication JSX", () => {
    expect(panelWorkspaceSource).toContain("<SigningPanel");
    expect(panelWorkspaceSource).toContain("<AuthenticationVerificationPanel");
    expect(workspaceSource).not.toContain('aria-label="Signing"');
    expect(workspaceSource).not.toContain('aria-label="API authentication"');
    expect(workspaceSource).not.toContain("function credentialImportStatus");
    expect(workspaceSource).not.toContain(
      "function credentialPersistenceLabel"
    );
    expect(workspaceSource).not.toContain("CREDENTIAL_JSON_IMPORT_HINT");
    expect(workspaceSource).not.toContain("ChangeEvent");
    expect(workspaceSource).not.toContain("ClipboardEvent");
    expect(workspaceSource).not.toContain("fileInputRef");
    expect(workspaceSource).not.toContain("pasteInputRef");
    expect(workspaceSource).not.toContain("replaceButtonRef");
    expect(workspaceSource).not.toContain("focusAfterImportRef");
    expect(workspaceSource).toContain("useCredentialPersistence");
    expect(workspaceSource).toContain("ports.importClientSigningJson");
    expect(workspaceSource).toContain(
      'signedRequests.begin("authentication-verification")'
    );
  });
});
