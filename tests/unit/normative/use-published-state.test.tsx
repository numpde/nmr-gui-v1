// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  createPublishedStateController
} from "../../../src/ui/published-state-controller";
import {
  usePublishedState,
  usePublishedStateController
} from "../../../src/ui/use-published-state";

describe("published state authority", () => {
  it("publishes synchronously to command readers", () => {
    const { result } = renderHook(() => usePublishedState(0));

    act(() => {
      result.current.publish(1);
      expect(result.current.read()).toBe(1);
      expect(result.current.revise((value) => value + 1)).toBe(2);
      expect(result.current.read()).toBe(2);
    });

    expect(result.current.state).toBe(2);
  });

  it("constructs lazy initial state only for the initial render", () => {
    const createInitial = vi.fn(() => ({ value: 1 }));
    const { result, rerender } = renderHook(() =>
      usePublishedState(createInitial)
    );

    rerender();

    expect(createInitial).toHaveBeenCalledOnce();
    expect(result.current.state).toEqual({ value: 1 });
  });

  it("keeps command methods stable while React observes publications", () => {
    const { result } = renderHook(() => usePublishedState(0));
    const methods = {
      read: result.current.read,
      publish: result.current.publish,
      revise: result.current.revise
    };

    act(() => result.current.publish(1));

    expect(result.current.state).toBe(1);
    expect(result.current.read).toBe(methods.read);
    expect(result.current.publish).toBe(methods.publish);
    expect(result.current.revise).toBe(methods.revise);
  });

  it("binds an externally owned controller to React", () => {
    const controller = createPublishedStateController(0);
    const { result } = renderHook(() =>
      usePublishedStateController(controller)
    );

    act(() => controller.publish(1));

    expect(result.current.state).toBe(1);
    expect(result.current.read()).toBe(1);
    expect(result.current.publish).toBe(controller.publish);
  });
});
