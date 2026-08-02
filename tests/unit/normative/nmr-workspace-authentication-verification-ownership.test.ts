import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workspaceSource = readFileSync(
  new URL(
    "../../../src/features/workspace/NmrWorkspace.tsx",
    import.meta.url
  ),
  "utf8"
);

describe("NmrWorkspace authentication-verification ownership", () => {
  it("binds verification to its feature controller", () => {
    expect(workspaceSource).toContain(
      "useAuthenticationVerificationController"
    );
    expect(workspaceSource).toContain(
      "authenticationVerificationStateForEpoch"
    );
    expect(workspaceSource).toContain(
      "authenticationVerificationController.owns"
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
