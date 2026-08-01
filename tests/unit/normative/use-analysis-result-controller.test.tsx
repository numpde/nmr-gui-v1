// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  createAnalysisResultController,
  type AnalysisResultController
} from "../../../src/features/workspace/analysis-result-controller";
import {
  useAnalysisResultController,
  useBoundAnalysisResultController
} from "../../../src/features/workspace/use-analysis-result-controller";

describe("AnalysisResult controller React binding", () => {
  it("keeps one controller and reacts to state publication", () => {
    const { result, rerender } = renderHook(() =>
      useAnalysisResultController()
    );
    const controller = result.current.controller;

    act(() => controller.reset());
    rerender();

    expect(result.current.controller).toBe(controller);
    expect(result.current.state).toBe(controller.read());
  });

  it("constructs lazy initial state once", () => {
    const initial = vi.fn(() => createAnalysisResultController().read());
    const { result, rerender } = renderHook(() =>
      useAnalysisResultController(initial)
    );

    rerender();

    expect(initial).toHaveBeenCalledOnce();
    expect(result.current.state).toBe(result.current.controller.read());
  });

  it("binds an external controller and cleans up", () => {
    const controller = createAnalysisResultController();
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
    }) satisfies AnalysisResultController;
    const { rerender, unmount, result } = renderHook(() =>
      useBoundAnalysisResultController(observedController)
    );

    expect(result.current.controller).toBe(observedController);
    expect(activeSubscriptions).toBe(1);
    rerender();
    expect(activeSubscriptions).toBe(1);
    unmount();
    expect(activeSubscriptions).toBe(0);
  });
});
