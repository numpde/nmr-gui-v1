import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workspace = readFileSync(new URL("../../../src/features/workspace/NmrWorkspace.tsx", import.meta.url), "utf8");
const signed = readFileSync(new URL("../../../src/features/workspace/signed-request-preparation.ts", import.meta.url), "utf8");
const jobCreate = readFileSync(new URL("../../../src/features/workspace/job-create-request-preparation.ts", import.meta.url), "utf8");
const jobCreateCoordinator = readFileSync(new URL("../../../src/features/workspace/coordinators/job-create-coordinator.ts", import.meta.url), "utf8");
const projection = readFileSync(new URL("../../../src/features/workspace/WorkspaceProjection.tsx", import.meta.url), "utf8");

describe("request-preparation ownership", () => {
  it("keeps preparation behind narrow adapters", () => {
    expect(workspace).toContain("createSignedRequestPreparer");
    expect(workspace).not.toContain("prepareJobCreateAttempt");
    expect(workspace).not.toContain("prepareSignedJobCreate");
    expect(jobCreateCoordinator).toContain("prepareJobCreateAttempt");
    expect(jobCreateCoordinator).toContain("prepareSignedJobCreate");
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
      "signedRequests.publishHandoff",
      "signedRequests.publishSettlement",
      "ports.runJobCreate",
      "ports.runJobDescriptionUpdate",
      "ports.runJobCancellation",
      "ports.runJobProviderSelectionUpdate"
    ]) expect(workspace).toContain(ownedByWorkspace);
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
