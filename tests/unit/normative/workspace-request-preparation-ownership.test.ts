import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workspace = readFileSync(new URL("../../../src/features/workspace/Workspace.tsx", import.meta.url), "utf8");
const signed = readFileSync(new URL("../../../src/features/workspace/signed-request-preparation.ts", import.meta.url), "utf8");
const jobCreate = readFileSync(new URL("../../../src/features/workspace/job-create-request-preparation.ts", import.meta.url), "utf8");
const jobCreateCoordinator = readFileSync(new URL("../../../src/features/workspace/coordinators/job-create-coordinator.ts", import.meta.url), "utf8");
const providerSelectionCoordinator = readFileSync(new URL("../../../src/features/workspace/coordinators/job-provider-selection-coordinator.ts", import.meta.url), "utf8");
const panelWorkspace = readFileSync(new URL("../../../src/features/workspace/PanelWorkspace.tsx", import.meta.url), "utf8");

describe("request-preparation ownership", () => {
  it("keeps preparation behind narrow adapters", () => {
    expect(workspace).toContain("createSignedRequestPreparer");
    expect(workspace).not.toContain("prepareJobCreateAttempt");
    expect(jobCreateCoordinator).toContain("prepareJobCreateAttempt");
    expect(jobCreateCoordinator).toContain("signedRequestPreparer.sign");
    expect(providerSelectionCoordinator).toContain("signedRequestPreparer.signRead");
    expect(providerSelectionCoordinator).toContain("signedRequestPreparer.signUpdate");
    for (const obsolete of [
      "requireSignedRequestCorrelation",
      "prepareJobCreateContext",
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
    expect(signed).not.toMatch(/from ["'].*(?:React|controller|runtime|developer-request-ledger|api-client)/i);
    expect(jobCreate).not.toContain("Controller");
    expect(jobCreate).not.toContain("signedRequests");
  });

  it("keeps cancellation presentation authority single-sourced", () => {
    const viewContract = readFileSync(new URL("../../../src/features/workspace/workspace-view.ts", import.meta.url), "utf8");
    expect(viewContract).toContain("cancellation: WorkspaceCancellationSnapshot");
    expect(viewContract).not.toMatch(/cancellationState\s*:/);
    expect(viewContract).not.toMatch(/cancellationTarget\s*:/);
    expect(panelWorkspace).toContain("beginAvailable: target !== undefined");
  });
});
