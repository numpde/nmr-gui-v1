// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  createJobDirectoryController,
  type JobDirectoryController
} from "../../../src/features/workspace/job-directory-controller";
import {
  useBoundJobDirectoryController,
  useJobDirectoryController
} from "../../../src/features/workspace/use-job-directory-controller";

describe("Job-directory controller React binding", () => {
  it("keeps one controller and reacts to compound state", () => {
    const { result, rerender } = renderHook(() =>
      useJobDirectoryController()
    );
    const controller = result.current.controller;

    act(() => controller.reset());
    rerender();

    expect(result.current.controller).toBe(controller);
    expect(result.current.state).toBe(controller.read());
  });

  it("constructs lazy initial state once", () => {
    const initial = vi.fn(() => createJobDirectoryController().read());
    const { result, rerender } = renderHook(() =>
      useJobDirectoryController(initial)
    );

    rerender();

    expect(initial).toHaveBeenCalledOnce();
    expect(result.current.state).toBe(result.current.controller.read());
  });

  it("binds an externally-owned controller and cleans up", () => {
    const controller = createJobDirectoryController();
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
    }) satisfies JobDirectoryController;
    const { rerender, unmount, result } = renderHook(() =>
      useBoundJobDirectoryController(observedController)
    );

    expect(result.current.controller).toBe(observedController);
    expect(activeSubscriptions).toBe(1);
    rerender();
    expect(activeSubscriptions).toBe(1);
    unmount();
    expect(activeSubscriptions).toBe(0);
  });
});
