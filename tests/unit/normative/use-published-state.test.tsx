// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { usePublishedState } from "../../../src/features/workspace/use-published-state";

describe("published state authority", () => {
  it("publishes synchronously to command readers", () => {
    const { result } = renderHook(() => usePublishedState(0));

    act(() => {
      result.current.publish(1);
      expect(result.current.read()).toBe(1);
      result.current.revise((value) => value + 1);
      expect(result.current.read()).toBe(2);
    });

    expect(result.current.state).toBe(2);
  });
});
