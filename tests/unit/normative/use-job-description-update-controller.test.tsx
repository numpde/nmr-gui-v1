// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { requireJobDescription } from "../../../src/api/job-description";
import { requireJobRef } from "../../../src/api/job-ref";
import {
  createJobDescriptionUpdateController,
  type JobDescriptionUpdateController
} from "../../../src/features/workspace/job-description-update-controller";
import type {
  JobDescriptionUpdateAttempt,
  JobDescriptionUpdateState
} from "../../../src/features/workspace/job-description-update-state";
import {
  useBoundJobDescriptionUpdateController,
  useJobDescriptionUpdateController
} from "../../../src/features/workspace/use-job-description-update-controller";
import { principalRef, projectRef } from "../helpers/public-api-refs";

const ATTEMPT: JobDescriptionUpdateAttempt = Object.freeze({
  apiOrigin: "https://api.example.test",
  actorRef: principalRef("principal:one"),
  projectRef: projectRef("project:alpha"),
  jobRef: requireJobRef("test Job reference", "job:one"),
  description: requireJobDescription(
    "test Job description",
    "Updated description"
  )
});

const INVALID = Object.freeze({
  status: "invalid",
  failure: { kind: "input-validation" as const },
  jobRef: ATTEMPT.jobRef,
  attemptedDescription: ATTEMPT.description,
  message: "Description update could not be prepared."
}) satisfies JobDescriptionUpdateState;

describe("Job-description update React binding", () => {
  it("owns one controller while publishing its handoff lifecycle", () => {
    const { result, rerender } = renderHook(() =>
      useJobDescriptionUpdateController()
    );
    const controller = result.current.controller;
    act(() => {
      const current = controller.read();
      if (current.status !== "idle") {
        throw new Error("Expected idle description state.");
      }
      const preparing = controller.beginPreparation(current, ATTEMPT);
      expect(preparing).toBeDefined();
      const running = controller.recordHandoff(preparing!);
      expect(running).toBeDefined();
      const saved = controller.recordResult(running!, {
        kind: "success",
        description: ATTEMPT.description
      });
      expect(saved).toBeDefined();
    });

    expect(result.current.state.status).toBe("saved");
    rerender();
    expect(result.current.controller).toBe(controller);
  });

  it("constructs lazy initial state only for the initial controller", () => {
    const createInitial = vi.fn(() => INVALID);
    const { result, rerender } = renderHook(() =>
      useJobDescriptionUpdateController(createInitial)
    );

    rerender();

    expect(createInitial).toHaveBeenCalledOnce();
    expect(result.current.state).toBe(INVALID);
    expect(result.current.controller.read()).toBe(INVALID);
  });

  it("binds an externally owned feature controller without replacing it", () => {
    const controller = createJobDescriptionUpdateController();
    const { result } = renderHook(() =>
      useBoundJobDescriptionUpdateController(controller)
    );

    act(() => {
      const current = controller.read();
      if (current.status !== "idle") {
        throw new Error("Expected idle description state.");
      }
      controller.recordInvalidInput(current, {
        jobRef: ATTEMPT.jobRef,
        attemptedDescription: ATTEMPT.description,
        message: INVALID.message
      });
    });

    expect(result.current.controller).toBe(controller);
    expect(result.current.state).toMatchObject(INVALID);
  });

  it("releases every external controller subscription on unmount", () => {
    const controller = createJobDescriptionUpdateController();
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
    }) satisfies JobDescriptionUpdateController;

    const { unmount } = renderHook(() =>
      useBoundJobDescriptionUpdateController(observedController)
    );
    expect(activeSubscriptions).toBe(1);
    expect(subscribe).toHaveBeenCalled();

    unmount();

    expect(activeSubscriptions).toBe(0);
  });
});
