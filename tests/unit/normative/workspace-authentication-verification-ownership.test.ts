import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workspaceSource = readFileSync(
  new URL(
    "../../../src/features/workspace/Workspace.tsx",
    import.meta.url
  ),
  "utf8"
);

describe("Workspace authentication-verification ownership", () => {
  it("composes the coordinator without owning its lifecycle", () => {
    expect(workspaceSource).toContain(
      "createAuthenticationVerificationCoordinator"
    );
    expect(workspaceSource).toContain(
      "verifyAuthentication: authenticationVerificationCoordinator.verify"
    );
    expect(workspaceSource).not.toContain("async function verifyAuthentication");
    expect(workspaceSource).not.toContain("runAuthenticationVerification({");
    expect(workspaceSource).not.toContain("buildAuthenticationVerificationUrl");
  });

  it("retains controller-owned projection state", () => {
    expect(workspaceSource).toContain(
      "useAuthenticationVerificationController"
    );
    expect(workspaceSource).toContain(
      "authenticationVerificationStateForEpoch"
    );
    expect(workspaceSource).toContain(
      "owns: authenticationVerificationController.owns"
    );
    expect(workspaceSource).not.toContain("usePublishedState");
    expect(workspaceSource).not.toContain(
      "type AuthenticationVerificationState"
    );
    expect(workspaceSource).not.toContain(
      "function authenticationVerificationStateFromResult"
    );
    expect(workspaceSource).not.toContain(
      "function authenticationVerificationMessage"
    );
    expect(workspaceSource).not.toContain("publishAuthenticationVerification");
    expect(workspaceSource).not.toContain("readAuthenticationVerification");
  });
});
