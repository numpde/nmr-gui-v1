// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { WorkspaceRecoveryBoundary } from "../../../src/features/workspace/WorkspaceRecoveryBoundary";

function BrokenWorkspace(): never {
  throw new Error("workspace render failed");
}

describe("Workspace recovery boundary", () => {
  afterEach(() => vi.restoreAllMocks());

  it("owns the workspace restart action", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    render(
      <WorkspaceRecoveryBoundary label="Workspace">
        <BrokenWorkspace />
      </WorkspaceRecoveryBoundary>
    );

    expect(screen.getByRole("button", { name: "Restart workspace" }))
      .toBeTruthy();
  });
});
