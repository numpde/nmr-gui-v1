import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workspace = readFileSync(new URL("../../../src/features/workspace/NmrWorkspace.tsx", import.meta.url), "utf8");
const signed = readFileSync(new URL("../../../src/features/workspace/signed-request-preparation.ts", import.meta.url), "utf8");
const jobCreate = readFileSync(new URL("../../../src/features/workspace/job-create-request-preparation.ts", import.meta.url), "utf8");
const jobCreateCoordinator = readFileSync(new URL("../../../src/features/workspace/coordinators/job-create-coordinator.ts", import.meta.url), "utf8");
const providerSelectionCoordinator = readFileSync(new URL("../../../src/features/workspace/coordinators/job-provider-selection-coordinator.ts", import.meta.url), "utf8");
const projection = readFileSync(new URL("../../../src/features/workspace/WorkspaceProjection.tsx", import.meta.url), "utf8");

describe("request-preparation ownership", () => {
  it("keeps preparation behind narrow adapters", () => {
    expect(workspace).toContain("createSignedRequestPreparer");
    expect(workspace).not.toContain("prepareJobCreateAttempt");
    expect(workspace).not.toContain("prepareSignedJobCreate");
    expect(jobCreateCoordinator).toContain("prepareJobCreateAttempt");
    expect(jobCreateCoordinator).toContain("prepareSignedJobCreate");
    expect(providerSelectionCoordinator).toContain("signedRequestPreparer.get");
    expect(providerSelectionCoordinator).toContain("signedRequestPreparer.json");
    for (const obsolete of [
      "buildSignedBodylessContext",
      "buildSignedJsonBodyContext",
      "buildSigningMaterialContext",
      "requireSignedRequestCorrelation",
      "prepareJobCreateContext",
      "buildSignedJobCreateContext",
      "requireRfc9421SignedRequest",
      "assertSignedRequestApiOrigin"
    ]) expect(workspace).not.toContain(obsolete);
    for (const ownedByWorkspace of [
      "useSignedRequestRuntime",
      "signedRequests.executeRead",
      "ports.runJobCreate",
      "ports.runJobDescriptionUpdate"
    ]) expect(workspace).toContain(ownedByWorkspace);
    expect(workspace).toContain("runJobProviderSelectionRead: ports.runJobProviderSelectionRead");
    expect(workspace).toContain("runJobProviderSelectionUpdate: ports.runJobProviderSelectionUpdate");
    expect(signed).not.toMatch(/from ["'].*(?:React|controller|runtime|WorkspaceProjection|developer-request-ledger|api-client)/i);
    expect(jobCreate).not.toContain("Controller");
    expect(jobCreate).not.toContain("signedRequests");
  });

  it("keeps cancellation projection authority single-sourced", () => {
    expect(projection).toContain("cancellation: WorkspaceCancellationProjectionSnapshot");
    expect(projection).not.toMatch(/cancellationState\s*:/);
    expect(projection).not.toMatch(/cancellationTarget\s*:/);
    expect(projection).toContain("beginAvailable: target !== undefined");
  });
});
