// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  createAuthenticationVerificationController,
  type AuthenticationVerificationController
} from "../../../src/features/workspace/authentication-verification-controller";
import {
  authenticationVerificationEpoch
} from "../../../src/features/workspace/authentication-verification-state";
import {
  useAuthenticationVerificationController,
  useBoundAuthenticationVerificationController
} from "../../../src/features/workspace/use-authentication-verification-controller";

describe("authentication-verification controller React binding", () => {
  it("keeps one controller and reacts to publication", () => {
    const { result, rerender } = renderHook(() =>
      useAuthenticationVerificationController()
    );
    const controller = result.current.controller;

    act(() => controller.recordInvalid(
      authenticationVerificationEpoch("https://api.example.test", 1),
      "Credential required."
    ));
    rerender();

    expect(result.current.controller).toBe(controller);
    expect(result.current.state).toBe(controller.read());
    expect(result.current.state).toMatchObject({ status: "invalid" });
  });

  it("constructs lazy initial state once", () => {
    const initial = vi.fn(() => ({ status: "idle" as const }));
    const { result, rerender } = renderHook(() =>
      useAuthenticationVerificationController(initial)
    );

    rerender();

    expect(initial).toHaveBeenCalledOnce();
    expect(result.current.state).toBe(result.current.controller.read());
  });

  it("binds an external controller and cleans up", () => {
    const controller = createAuthenticationVerificationController();
    let activeSubscriptions = 0;
    const observed = Object.freeze({
      ...controller,
      subscribe: vi.fn((listener: () => void) => {
        activeSubscriptions += 1;
        const release = controller.subscribe(listener);
        return () => {
          activeSubscriptions -= 1;
          release();
        };
      })
    }) satisfies AuthenticationVerificationController;
    const { result, rerender, unmount } = renderHook(() =>
      useBoundAuthenticationVerificationController(observed)
    );

    expect(result.current.controller).toBe(observed);
    expect(activeSubscriptions).toBe(1);
    rerender();
    expect(activeSubscriptions).toBe(1);
    unmount();
    expect(activeSubscriptions).toBe(0);
  });
});
