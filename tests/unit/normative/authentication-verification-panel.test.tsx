// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AuthenticationVerificationPanel } from "../../../src/features/workspace/AuthenticationVerificationPanel";
import type { AuthenticationVerificationState } from "../../../src/features/workspace/authentication-verification-state";
import { principalRef } from "../helpers/public-api-refs";

afterEach(cleanup);

describe("AuthenticationVerificationPanel", () => {
  it("renders no status while idle", () => {
    render(<AuthenticationVerificationPanel
      state={{ status: "idle" }}
      onVerify={vi.fn()}
    />);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("disables and marks the verification command busy while running", () => {
    render(<AuthenticationVerificationPanel
      state={{
        status: "running",
        apiOrigin: "https://api.example.test",
        credentialRevision: 1,
        principalRef: principalRef("principal:user:test-user")
      }}
      onVerify={vi.fn()}
    />);
    const button = screen.getByRole("button", {
      name: "Verify API authentication"
    });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(button.getAttribute("aria-busy")).toBe("true");
  });

  it.each([
    {
      status: "success",
      apiOrigin: "https://api.example.test",
      credentialRevision: 1,
      httpStatus: 204
    },
    {
      status: "authentication-failure",
      apiOrigin: "https://api.example.test",
      credentialRevision: 1,
      httpStatus: 401,
      title: "Authentication required"
    },
    {
      status: "problem",
      apiOrigin: "https://api.example.test",
      credentialRevision: 1,
      httpStatus: 503,
      title: "Unavailable"
    },
    {
      status: "malformed-response",
      apiOrigin: "https://api.example.test",
      credentialRevision: 1,
      httpStatus: 200,
      message: "Malformed response."
    },
    {
      status: "timeout",
      apiOrigin: "https://api.example.test",
      credentialRevision: 1,
      message: "Verification timed out."
    },
    {
      status: "network-error",
      apiOrigin: "https://api.example.test",
      credentialRevision: 1,
      message: "Network failed."
    },
    {
      status: "invalid",
      apiOrigin: "https://api.example.test",
      credentialRevision: 1,
      message: "Credential is not ready."
    }
  ] as const)("renders %s evidence", (state) => {
    render(<AuthenticationVerificationPanel
      state={state as AuthenticationVerificationState}
      onVerify={vi.fn()}
    />);
    const feedback = screen.getByRole("status").textContent;
    expect(feedback).toBeTruthy();
    if ("httpStatus" in state) expect(feedback).toContain(`HTTP ${state.httpStatus}`);
    if ("title" in state) expect(feedback).toContain(state.title);
    if (state.status === "invalid") expect(feedback).toContain(state.message);
  });

  it("calls Verify exactly once per click", async () => {
    const user = userEvent.setup();
    const onVerify = vi.fn();
    render(<AuthenticationVerificationPanel
      state={{ status: "idle" }}
      onVerify={onVerify}
    />);
    await user.click(screen.getByRole("button", {
      name: "Verify API authentication"
    }));
    expect(onVerify).toHaveBeenCalledOnce();
  });
});
