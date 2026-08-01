// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  createAnalysisKindController,
  type AnalysisKindController
} from "../../../src/features/workspace/analysis-kind-controller";
import {
  useAnalysisKindController,
  useBoundAnalysisKindController
} from "../../../src/features/workspace/use-analysis-kind-controller";
import { refreshTarget } from "../../../src/features/workspace/page-target";
import { principalRef, projectRef } from "../helpers/public-api-refs";

const SCOPE = {
  apiOrigin: "https://api.example.test",
  credentialRevision: 1,
  principalRef: principalRef("principal:owner"),
  projectRef: projectRef("project:alpha")
};

describe("AnalysisKind controller React binding", () => {
  it("is stable and constructs lazy initial state once", () => {
    const initial = vi.fn(() => createAnalysisKindController().read());
    const { result, rerender } = renderHook(() => useAnalysisKindController(initial));
    const controller = result.current.controller;
    rerender();
    expect(result.current.controller).toBe(controller);
    expect(initial).toHaveBeenCalledOnce();
    expect(result.current.state).toBe(controller.read());
  });

  it("binds an external controller and cleans up", () => {
    const controller = createAnalysisKindController();
    let subscriptions = 0;
    const external = Object.freeze({
      ...controller,
      subscribe: vi.fn((listener: () => void) => {
        subscriptions += 1;
        const release = controller.subscribe(listener);
        return () => { subscriptions -= 1; release(); };
      })
    }) satisfies AnalysisKindController;
    const { unmount, result } = renderHook(() => useBoundAnalysisKindController(external));
    expect(result.current.controller).toBe(external);
    expect(subscriptions).toBe(1);
    unmount();
    expect(subscriptions).toBe(0);
  });

  it("reacts to a semantic read publication", () => {
    const { result } = renderHook(() => useAnalysisKindController());
    act(() => {
      result.current.controller.beginRead(SCOPE, refreshTarget(SCOPE));
    });
    expect(result.current.state.status).toBe("running");
  });
});
