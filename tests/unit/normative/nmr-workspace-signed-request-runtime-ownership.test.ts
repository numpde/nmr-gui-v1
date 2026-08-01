import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workspaceSource = readFileSync(
  new URL(
    "../../../src/features/workspace/NmrWorkspace.tsx",
    import.meta.url
  ),
  "utf8"
);

describe("NmrWorkspace signed-request runtime ownership", () => {
  it("keeps request lifetimes and evidence behind the headless runtime", () => {
    expect(workspaceSource).toContain("useSignedRequestRuntime");
    expect(workspaceSource).not.toContain("createRequestLifetimeRegistry");
    expect(workspaceSource).not.toContain("useDeveloperRequestLedger");
    for (const helper of [
      "beginSignedRequest",
      "releaseSignedRequest",
      "settleDeveloperRequestWhenAborted",
      "publishRequestHandoff",
      "publishSignedRequestSnapshot",
      "executeSignedRead",
      "developerSnapshotFromSignedRead"
    ]) {
      expect(workspaceSource).not.toMatch(
        new RegExp(`(?:function\\s+${helper}\\b|(?:const|let)\\s+${helper}\\s*=)`)
      );
    }
    expect(workspaceSource).not.toContain(
      "type SignedRequestRun<Owner extends SignedRequestOwner>"
    );
    expect(workspaceSource).not.toContain(
      "type SignedBodylessContext<Method extends \"GET\" | \"PUT\">"
    );
    expect(workspaceSource).not.toContain(
      "type SignedReadFailurePhase"
    );
  });
});
