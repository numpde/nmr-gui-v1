// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { FeatureErrorBoundary } from "../../../src/ui/FeatureErrorBoundary";
import {
  WorkspaceProjection,
  type WorkspaceProjectionCommands,
  type WorkspaceProjectionSnapshot
} from "../../../src/features/workspace/WorkspaceProjection";

function malformedSnapshot(readiness: WorkspaceProjectionSnapshot["signingReadiness"]): WorkspaceProjectionSnapshot {
  return {
    signingReadiness: readiness,
    get projectScope(): never {
      throw new Error("malformed projection input");
    }
  } as unknown as WorkspaceProjectionSnapshot;
}

const commands = {} as WorkspaceProjectionCommands;

afterEach(cleanup);

describe("WorkspaceProjection boundary", () => {
  it("does not evaluate projection input before the readiness gate", () => {
    const required = render(<WorkspaceProjection snapshot={malformedSnapshot("credential-required")} commands={commands} />);
    expect(required.container.firstChild).toBeNull();
    required.unmount();

    render(<WorkspaceProjection snapshot={malformedSnapshot("https-required")} commands={commands} />);
    expect(screen.getByRole("alert").textContent).toContain("Signed requests require an HTTPS API origin.");
  });

  it("contains a projection failure without unmounting its owner and retries it", () => {
    const snapshot = { current: malformedSnapshot("ready") };
    function Harness() {
      return (
        <>
          <span data-testid="owner">owner-mounted</span>
          <FeatureErrorBoundary label="Workspace controls" failureMessage="Projection failed" retryLabel="Try again">
            <WorkspaceProjection snapshot={snapshot.current} commands={commands} />
          </FeatureErrorBoundary>
        </>
      );
    }

    const view = render(<Harness />);
    expect(screen.getByTestId("owner")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("Projection failed");

    snapshot.current = malformedSnapshot("credential-required");
    view.rerender(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(screen.getByTestId("owner")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    view.unmount();
  });
});
