// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  useBoundJobProviderSelectionController,
  useJobProviderSelectionController
} from "../../../src/features/workspace/use-job-provider-selection-controller";
import { createJobProviderSelectionController } from "../../../src/features/workspace/job-provider-selection-controller";

describe("Job-provider-selection controller React binding", () => {
  it("keeps one controller identity while publishing compound state", () => {
    const { result, rerender } = renderHook(() =>
      useJobProviderSelectionController()
    );
    const controller = result.current.controller;

    act(() => controller.resetForContext("job-change"));

    expect(result.current.controller).toBe(controller);
    expect(result.current.state).toBe(controller.read());
    rerender();
    expect(result.current.controller).toBe(controller);
  });

  it("binds an externally owned controller", () => {
    const controller = createJobProviderSelectionController();
    const { result } = renderHook(() =>
      useBoundJobProviderSelectionController(controller)
    );

    expect(result.current.controller).toBe(controller);
    expect(result.current.state).toBe(controller.read());
  });
});
