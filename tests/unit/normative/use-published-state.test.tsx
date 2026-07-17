// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { usePublishedState } from "../../../src/ui/use-published-state";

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
});
