// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  createJobCreateController,
  type JobCreateController
} from "../../../src/features/workspace/job-create-controller";
import {
  useBoundJobCreateController,
  useJobCreateController
} from "../../../src/features/workspace/use-job-create-controller";

describe("Job-create controller React binding", () => {
  it("keeps one controller identity while publishing compound state", () => {
    const { result, rerender } = renderHook(() => useJobCreateController());
    const controller = result.current.controller;

    act(() => controller.cancelObservation());

    expect(result.current.controller).toBe(controller);
    expect(result.current.state).toBe(controller.read());
    rerender();
    expect(result.current.controller).toBe(controller);
  });

  it("constructs lazy initial state only once", () => {
    const initial = vi.fn(() => createJobCreateController().read());
    const { result, rerender } = renderHook(() =>
      useJobCreateController(initial)
    );

    rerender();

    expect(initial).toHaveBeenCalledOnce();
    expect(result.current.state).toBe(result.current.controller.read());
  });

  it("binds an externally owned controller", () => {
    const controller = createJobCreateController();
    const { result } = renderHook(() =>
      useBoundJobCreateController(controller)
    );

    expect(result.current.controller).toBe(controller);
    expect(result.current.state).toBe(controller.read());
  });

  it("releases every external controller subscription on unmount", () => {
    const controller = createJobCreateController();
    let activeSubscriptions = 0;
    const subscribe = vi.fn((listener: () => void) => {
      activeSubscriptions += 1;
      const release = controller.subscribe(listener);
      return () => {
        activeSubscriptions -= 1;
        release();
      };
    });
    const observedController = Object.freeze({
      ...controller,
      subscribe
    }) satisfies JobCreateController;

    const { unmount } = renderHook(() =>
      useBoundJobCreateController(observedController)
    );
    expect(activeSubscriptions).toBe(1);
    unmount();
    expect(activeSubscriptions).toBe(0);
  });
});
