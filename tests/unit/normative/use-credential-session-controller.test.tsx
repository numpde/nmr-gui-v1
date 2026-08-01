// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  createCredentialSessionController,
  type CredentialSessionController
} from "../../../src/features/workspace/credential-session-controller";
import {
  useBoundCredentialSessionController,
  useCredentialSessionController
} from "../../../src/features/workspace/use-credential-session-controller";

describe("Credential-session controller React binding", () => {
  it("keeps one controller and reacts to compound publication", () => {
    const { result, rerender } = renderHook(() =>
      useCredentialSessionController()
    );
    const controller = result.current.controller;

    act(() => controller.editImportDraft("credential-json"));
    rerender();

    expect(result.current.controller).toBe(controller);
    expect(result.current.state).toBe(controller.read());
    expect(result.current.state.importWorkflow).toMatchObject({
      status: "editing",
      draft: "credential-json"
    });
  });

  it("constructs lazy initial state once", () => {
    const initial = vi.fn(() => createCredentialSessionController().read());
    const { result, rerender } = renderHook(() =>
      useCredentialSessionController(initial)
    );

    rerender();

    expect(initial).toHaveBeenCalledOnce();
    expect(result.current.state).toBe(result.current.controller.read());
  });

  it("binds an external controller and cleans up", () => {
    const controller = createCredentialSessionController();
    let activeSubscriptions = 0;
    const observedController = Object.freeze({
      ...controller,
      subscribe: vi.fn((listener: () => void) => {
        activeSubscriptions += 1;
        const release = controller.subscribe(listener);
        return () => {
          activeSubscriptions -= 1;
          release();
        };
      })
    }) satisfies CredentialSessionController;
    const { rerender, unmount, result } = renderHook(() =>
      useBoundCredentialSessionController(observedController)
    );

    expect(result.current.controller).toBe(observedController);
    expect(activeSubscriptions).toBe(1);
    rerender();
    expect(activeSubscriptions).toBe(1);
    unmount();
    expect(activeSubscriptions).toBe(0);
  });
});
