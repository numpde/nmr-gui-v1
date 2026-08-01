// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  createExecutionAttemptController,
  type ExecutionAttemptController
} from "../../../src/features/workspace/execution-attempt-controller";
import {
  useBoundExecutionAttemptController,
  useExecutionAttemptController
} from "../../../src/features/workspace/use-execution-attempt-controller";

describe("ExecutionAttempt controller React binding", () => {
  it("keeps one controller and reacts to publication", () => {
    const { result, rerender } = renderHook(() =>
      useExecutionAttemptController()
    );
    const controller = result.current.controller;

    act(() => controller.reset());
    rerender();

    expect(result.current.controller).toBe(controller);
    expect(result.current.state).toBe(controller.read());
  });

  it("constructs lazy initial state once", () => {
    const initial = vi.fn(() => createExecutionAttemptController().read());
    const { result, rerender } = renderHook(() =>
      useExecutionAttemptController(initial)
    );

    rerender();

    expect(initial).toHaveBeenCalledOnce();
    expect(result.current.state).toBe(result.current.controller.read());
  });

  it("binds an external controller and cleans up", () => {
    const controller = createExecutionAttemptController();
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
    }) satisfies ExecutionAttemptController;
    const { rerender, unmount, result } = renderHook(() =>
      useBoundExecutionAttemptController(observedController)
    );

    expect(result.current.controller).toBe(observedController);
    expect(activeSubscriptions).toBe(1);
    rerender();
    expect(activeSubscriptions).toBe(1);
    unmount();
    expect(activeSubscriptions).toBe(0);
  });
});
