// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  createProjectDirectoryController,
  type ProjectDirectoryController
} from "../../../src/features/workspace/project-directory-controller";
import {
  useBoundProjectDirectoryController,
  useProjectDirectoryController
} from "../../../src/features/workspace/use-project-directory-controller";

describe("Project-directory controller React binding", () => {
  it("keeps one controller and reacts to compound state", () => {
    const { result, rerender } = renderHook(() =>
      useProjectDirectoryController()
    );
    const controller = result.current.controller;

    act(() => controller.reset());
    rerender();

    expect(result.current.controller).toBe(controller);
    expect(result.current.state).toBe(controller.read());
  });

  it("constructs lazy initial state once", () => {
    const initial = vi.fn(() => createProjectDirectoryController().read());
    const { result, rerender } = renderHook(() =>
      useProjectDirectoryController(initial)
    );

    rerender();

    expect(initial).toHaveBeenCalledOnce();
    expect(result.current.state).toBe(result.current.controller.read());
  });

  it("binds an external controller and cleans up", () => {
    const controller = createProjectDirectoryController();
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
    }) satisfies ProjectDirectoryController;
    const { rerender, unmount, result } = renderHook(() =>
      useBoundProjectDirectoryController(observedController)
    );

    expect(result.current.controller).toBe(observedController);
    expect(activeSubscriptions).toBe(1);
    rerender();
    expect(activeSubscriptions).toBe(1);
    unmount();
    expect(activeSubscriptions).toBe(0);
  });
});
