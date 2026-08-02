import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workspaceSource = readFileSync(
  new URL(
    "../../../src/features/workspace/NmrWorkspace.tsx",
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

    const fileImportStart = workspaceSource.indexOf(
      "async function handleCredentialFileSelected"
    );
    const fileImportEnd = workspaceSource.indexOf(
      "function updateCredentialJsonDraft",
      fileImportStart
    );
    const fileImportSource = workspaceSource.slice(
      fileImportStart,
      fileImportEnd
    );
    expect(fileImportStart).toBeGreaterThanOrEqual(0);
    expect(fileImportEnd).toBeGreaterThan(fileImportStart);
    expect(fileImportSource.indexOf(
      "credentialPersistence.supersedeRestore()"
    )).toBeLessThan(fileImportSource.indexOf(
      "credentialSessionController.beginImport(\"\")"
    ));
  });
});
