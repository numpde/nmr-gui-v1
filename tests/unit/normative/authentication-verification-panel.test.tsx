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
    [{
      status: "success",
      apiOrigin: "https://api.example.test",
      credentialRevision: 1,
      httpStatus: 204
    }, "✅ Signed verification request accepted (HTTP 204)."],
    [{
      status: "authentication-failure",
      apiOrigin: "https://api.example.test",
      credentialRevision: 1,
      httpStatus: 401,
      title: "Authentication required"
    }, "Verification request rejected (HTTP 401): Authentication required"],
    [{
      status: "problem",
      apiOrigin: "https://api.example.test",
      credentialRevision: 1,
      httpStatus: 503,
      title: "Unavailable"
    }, "Verification request failed (HTTP 503): Unavailable"],
    [{
      status: "malformed-response",
      apiOrigin: "https://api.example.test",
      credentialRevision: 1,
      httpStatus: 200,
      message: "Malformed response."
    }, "Verification response did not match the API contract (HTTP 200)."],
    [{
      status: "timeout",
      apiOrigin: "https://api.example.test",
      credentialRevision: 1,
      message: "Verification timed out."
    }, "Verification request timed out before a response was received."],
    [{
      status: "network-error",
      apiOrigin: "https://api.example.test",
      credentialRevision: 1,
      message: "Network failed."
    }, "Verification request failed before a response was received."],
    [{
      status: "invalid",
      apiOrigin: "https://api.example.test",
      credentialRevision: 1,
      message: "Credential is not ready."
    }, "Credential is not ready."]
  ] as const)("renders %s evidence", (state, message) => {
    render(<AuthenticationVerificationPanel
      state={state as AuthenticationVerificationState}
      onVerify={vi.fn()}
    />);
    expect(screen.getByRole("status").textContent).toBe(message);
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
