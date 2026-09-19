// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  PanelWorkspaceView
} from "../../../src/features/workspace/PanelWorkspace";
import type {
  WorkspaceCommands,
  WorkspaceSnapshot
} from "../../../src/features/workspace/workspace-view";

function malformedSnapshot(readiness: WorkspaceSnapshot["signingReadiness"]): WorkspaceSnapshot {
  return {
    identity: {
      credential: null,
      rememberedCredentials: [],
      importWorkflow: { status: "closed" },
      persistence: { status: "session-only" },
      credentialChangeLocked: false,
      credentialLockedBySignedMutation: false,
      authenticationVerification: { status: "idle" }
    },
    notifications: [],
    tabLocalMutationRecovery: false,
    signingReadiness: readiness,
    get projectScope(): never {
      throw new Error("malformed workspace input");
    }
  } as unknown as WorkspaceSnapshot;
}

const commands = { identity: {}, notifications: { dismiss: () => {}, reportIssue: () => {} } } as unknown as WorkspaceCommands;

afterEach(cleanup);

describe("PanelWorkspaceView readiness", () => {
  it("does not evaluate workspace controls before the readiness gate", () => {
    const required = render(<PanelWorkspaceView snapshot={malformedSnapshot("credential-required")} commands={commands} />);
    expect(screen.queryByRole("alert")).toBeNull();
    required.unmount();

    render(<PanelWorkspaceView snapshot={malformedSnapshot("https-required")} commands={commands} />);
    expect(screen.getByRole("alert").textContent).toContain("Signed requests require an HTTPS API origin.");
  });
});
