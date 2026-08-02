import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workspaceSource = readFileSync(
  new URL(
    "../../../src/features/workspace/NmrWorkspace.tsx",
    import.meta.url
  ),
  "utf8"
);
const jobCreatePanelSource = readFileSync(
  new URL(
    "../../../src/features/workspace/JobCreatePanel.tsx",
    import.meta.url
  ),
  "utf8"
);
const signingPanelSource = readFileSync(
  new URL(
    "../../../src/features/workspace/SigningPanel.tsx",
    import.meta.url
  ),
  "utf8"
);
const signingModelSource = readFileSync(
  new URL(
    "../../../src/features/workspace/signing-panel-model.ts",
    import.meta.url
  ),
  "utf8"
);

describe("NmrWorkspace Job-create presentation ownership", () => {
  it("delegates capability-free Job-create presentation", () => {
    expect(workspaceSource).toContain("<JobCreatePanel");
    expect(workspaceSource).toContain("jobCreatePanelModel({");
    expect(workspaceSource).not.toContain('aria-label="Create job"');
    expect(workspaceSource).not.toContain("function JobCreateResultView");
    expect(workspaceSource).not.toContain("function jobCreateCommandLabel");
    expect(workspaceSource).not.toContain(
      "function jobCreateStartBlockedMessage"
    );
    for (const obsolete of [
      "jobCreateNextActionRef",
      "jobCreateEditingRef",
      "jobCreateRecoveryStatusRef",
      "jobCreateActionGroupRef",
      "signingCredential=",
      "signingCredential:"
    ]) {
      expect(workspaceSource).not.toContain(obsolete);
    }
    expect(workspaceSource).toContain("function submitJobCreate");
    expect(workspaceSource).toContain("function executeJobCreateSigning");
    expect(workspaceSource).toContain("ports.runJobCreate");
    expect(workspaceSource).toContain("jobCreateController");
  });

  it("keeps signing and Job-create views free of live capabilities", () => {
    for (const source of [jobCreatePanelSource, signingPanelSource]) {
      for (const forbidden of [
        "CredentialSessionController",
        "AdmittedSigningCredential",
        "ImportedSigningCredential",
        "CryptoKey",
        "WorkspacePorts",
        "SignedRequestRuntime",
        "createApiClient"
      ]) {
        expect(source).not.toContain(forbidden);
      }
    }
    expect(signingModelSource).not.toContain("credential-persistence\"");
    expect(signingModelSource).toContain("credential-persistence-state");
  });
});
