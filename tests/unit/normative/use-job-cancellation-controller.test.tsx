// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { requireJobRef } from "../../../src/api/job-ref";
import {
  beginJobCancellationConfirmation,
  createJobCancellationController,
  type JobCancellationController
} from "../../../src/features/workspace/job-cancellation-controller";
import {
  jobCancellationProjectScope,
  type JobCancellationAttempt,
  type JobCancellationState
} from "../../../src/features/workspace/job-cancellation-state";
import {
  useBoundJobCancellationController,
  useJobCancellationController
} from "../../../src/features/workspace/use-job-cancellation-controller";
import { principalRef, projectRef } from "../helpers/public-api-refs";
import { jobSnapshot } from "../helpers/job-snapshot";

const INVALID: JobCancellationState = Object.freeze({
  status: "invalid",
  actorRef: principalRef("principal:one"),
  expectedJob: jobSnapshot({
    submitterRef: principalRef("principal:submitter"),
    jobRef: requireJobRef("test Job reference", "job:one"),
    projectRef: projectRef("project:alpha")
  }),
  jobRef: requireJobRef("test Job reference", "job:one"),
  apiOrigin: "https://api.example.test",
  credentialRevision: 1,
  projectRef: projectRef("project:alpha"),
  message: "Cancellation could not be prepared."
});
const ATTEMPT: JobCancellationAttempt = {
  actorRef: INVALID.status === "invalid" ? INVALID.actorRef : principalRef("principal:one"),
  expectedJob: INVALID.status === "invalid" ? INVALID.expectedJob : jobSnapshot(),
  jobRef: INVALID.status === "invalid" ? INVALID.jobRef : requireJobRef("test Job", "job:one"),
  apiOrigin: "https://api.example.test",
  credentialRevision: 1,
  projectRef: projectRef("project:alpha")
};
function confirming() {
  const state = beginJobCancellationConfirmation(
    { status: "idle" },
    {
      scope: jobCancellationProjectScope(ATTEMPT),
      expectedJob: ATTEMPT.expectedJob,
      jobRef: ATTEMPT.jobRef
    }
  );
  if (state.status !== "confirming") {
    throw new Error("Expected confirming cancellation fixture.");
  }
  return state;
}
const CONFIRMING = confirming();

describe("Job-cancellation React binding", () => {
  it("owns one controller while publishing its current snapshot", () => {
    const { result, rerender } = renderHook(() =>
      useJobCancellationController(CONFIRMING)
    );
    const controller = result.current.controller;

    act(() => {
      controller.dismissConfirmation(CONFIRMING);
      expect(controller.read()).toEqual({ status: "idle" });
    });

    expect(result.current.state).toEqual({ status: "idle" });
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
    const controller = createJobCancellationController(CONFIRMING);
    const { result } = renderHook(() =>
      useBoundJobCancellationController(controller)
    );

    act(() => controller.dismissConfirmation(CONFIRMING));

    expect(result.current.controller).toBe(controller);
    expect(result.current.state).toEqual({ status: "idle" });
  });

  it("releases the external controller subscription on unmount", () => {
    const controller = createJobCancellationController();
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
    }) satisfies JobCancellationController;

    const { unmount } = renderHook(() =>
      useBoundJobCancellationController(observedController)
    );
    expect(activeSubscriptions).toBe(1);

    unmount();

    expect(activeSubscriptions).toBe(0);
  });
});
