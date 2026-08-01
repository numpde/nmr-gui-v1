// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { requireJobRef } from "../../../src/api/job-ref";
import {
  createJobCancellationController,
  type JobCancellationController,
  type JobCancellationState
} from "../../../src/features/workspace/job-cancellation-controller";
import {
  useBoundJobCancellationController,
  useJobCancellationController
} from "../../../src/features/workspace/use-job-cancellation-controller";
import { projectRef } from "../helpers/public-api-refs";

const INVALID: JobCancellationState = Object.freeze({
  status: "invalid",
  actorRef: "principal:one",
  jobRef: requireJobRef("test Job reference", "job:one"),
  apiOrigin: "https://api.example.test",
  credentialRevision: 1,
  projectRef: projectRef("project:alpha"),
  message: "Cancellation could not be prepared."
});

describe("Job-cancellation React binding", () => {
  it("owns one controller while publishing its current snapshot", () => {
    const { result, rerender } = renderHook(() =>
      useJobCancellationController()
    );
    const controller = result.current.controller;

    act(() => {
      controller.transition(INVALID);
      expect(controller.read()).toBe(INVALID);
    });

    expect(result.current.state).toBe(INVALID);
    rerender();
    expect(result.current.controller).toBe(controller);
  });

  it("constructs lazy initial state only for the initial controller", () => {
    const createInitial = vi.fn(() => INVALID);
    const { result, rerender } = renderHook(() =>
      useJobCancellationController(createInitial)
    );

    rerender();

    expect(createInitial).toHaveBeenCalledOnce();
    expect(result.current.state).toBe(INVALID);
    expect(result.current.controller.read()).toBe(INVALID);
  });

  it("binds an externally owned feature controller without replacing it", () => {
    const controller = createJobCancellationController();
    const { result } = renderHook(() =>
      useBoundJobCancellationController(controller)
    );

    act(() => controller.transition(INVALID));

    expect(result.current.controller).toBe(controller);
    expect(result.current.state).toBe(INVALID);
  });

  it("releases the external controller subscription on unmount", () => {
    const controller = createJobCancellationController();
    const unsubscribe = vi.fn();
    const subscribe = vi.fn((listener: () => void) => {
      const release = controller.subscribe(listener);
      return () => {
        unsubscribe();
        release();
      };
    });
    const observedController = Object.freeze({
      ...controller,
      subscribe
    }) satisfies JobCancellationController;

    const { unmount } = renderHook(() =>
      useBoundJobCancellationController(observedController)
    );
    expect(subscribe).toHaveBeenCalledOnce();

    unmount();

    expect(unsubscribe).toHaveBeenCalledOnce();
  });
});
