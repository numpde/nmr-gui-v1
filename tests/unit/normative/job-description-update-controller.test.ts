import { describe, expect, it, vi } from "vitest";

import { requireJobDescription } from "../../../src/api/job-description";
import { requireJobRef } from "../../../src/api/job-ref";
import {
  createJobDescriptionUpdateController,
  type JobDescriptionUpdateAttempt
} from "../../../src/features/workspace/job-description-update-controller";
import { principalRef, projectRef } from "../helpers/public-api-refs";

const ATTEMPT: JobDescriptionUpdateAttempt = Object.freeze({
  apiOrigin: "https://api.example.test",
  actorRef: principalRef("principal:one"),
  projectRef: projectRef("project:alpha"),
  jobRef: requireJobRef("Test Job", "job:first"),
  description: requireJobDescription("Test description", "Updated description")
});
const TARGET = {
  apiOrigin: ATTEMPT.apiOrigin,
  actorRef: ATTEMPT.actorRef,
  projectRef: ATTEMPT.projectRef,
  jobRef: ATTEMPT.jobRef
};

function idleCandidate(controller: ReturnType<typeof createJobDescriptionUpdateController>) {
  const state = controller.read();
  if (state.status !== "idle") throw new Error("Expected idle description state.");
  return state;
}

describe("Job-description update controller", () => {
  it("requires observation before starting another replacement, even with the same value", () => {
    const recovery = { status: "unconfirmed" as const, ...ATTEMPT, message: "Unknown outcome." };
    const controller = createJobDescriptionUpdateController(recovery);
    expect(controller.beginPreparation(recovery, ATTEMPT)).toBeUndefined();
    expect(controller.read()).toBe(recovery);
    const observed = controller.reconcileObservation(recovery, TARGET, requireJobDescription("Current", "Another editor's value"));
    expect(observed).toMatchObject({ status: "observed", jobRef: ATTEMPT.jobRef });
    if (!observed) throw new Error("Expected current observation.");
    expect(controller.beginPreparation(observed, ATTEMPT)).toMatchObject({ status: "preparing", description: ATTEMPT.description });
  });
  it("exposes only read, subscribe, and semantic operations", () => {
    const controller = createJobDescriptionUpdateController();
    expect(controller).not.toHaveProperty("publish");
    expect(controller).not.toHaveProperty("revise");
    expect(controller).not.toHaveProperty("transition");
  });

  it("rejects active initial states", () => {
    expect(() => createJobDescriptionUpdateController({
      status: "preparing", ...ATTEMPT
    })).toThrow("active preparing");
    expect(() => createJobDescriptionUpdateController({
      status: "running", ...ATTEMPT
    })).toThrow("active running");
  });

  it("owns ordinary preparation, handoff, and success settlement", () => {
    const controller = createJobDescriptionUpdateController();
    const preparing = controller.beginPreparation(
      idleCandidate(controller),
      ATTEMPT
    )!;
    const running = controller.recordHandoff(preparing)!;
    const saved = controller.recordResult(running, {
      kind: "success",
      description: ATTEMPT.description
    })!;

    expect(preparing.status).toBe("preparing");
    expect(running.status).toBe("running");
    expect(saved).toEqual({
      status: "saved",
      jobRef: ATTEMPT.jobRef,
      description: ATTEMPT.description
    });
    expect(Object.isFrozen(preparing)).toBe(true);
    expect(Object.isFrozen(running)).toBe(true);
    expect(Object.isFrozen(saved)).toBe(true);
  });

  it("rejects both exact and changed resubmissions before observation", () => {
    const handedOff = createJobDescriptionUpdateController();
    const active = handedOff.beginPreparation(idleCandidate(handedOff), ATTEMPT)!;
    const runningState = handedOff.recordHandoff(active)!;
    const recovery = handedOff.recordResult(runningState, {
      kind: "unconfirmed",
      message: "Unknown outcome."
    })!;
    const controller = createJobDescriptionUpdateController(recovery);
    expect(controller.beginPreparation(recovery, ATTEMPT)).toBeUndefined();
    expect(controller.beginPreparation(recovery, {
      ...ATTEMPT,
      description: requireJobDescription("Other", "Other description")
    })).toBeUndefined();
    expect(controller.read()).toBe(recovery);
  });

  it("records retry mismatch and invalid input without overwriting recovery", () => {
    const controller = createJobDescriptionUpdateController({
      status: "unconfirmed",
      ...ATTEMPT,
      message: "Unknown outcome."
    });
    const candidate = controller.read();
    if (candidate.status !== "unconfirmed") throw new Error("Expected recovery.");
    const listener = vi.fn();
    const release = controller.subscribe(listener);
    const next = controller.recordRetryMismatch(candidate, "Retry exact value.")!;
    expect(next.message).toBe("Retry exact value.");
    expect(next).toBe(controller.read());
    const callsAfterChange = listener.mock.calls.length;
    expect(controller.recordRetryMismatch(next, "Retry exact value.")).toBeUndefined();
    expect(listener).toHaveBeenCalledTimes(callsAfterChange);
    expect(controller.read()).toMatchObject({
      status: "unconfirmed",
      message: "Retry exact value."
    });
    expect(listener).toHaveBeenCalledOnce();
    release();
  });

  it("returns the exact published object for invalid input and resolved clearing", () => {
    const invalidController = createJobDescriptionUpdateController();
    const invalid = invalidController.recordInvalidInput(idleCandidate(invalidController), {
      jobRef: ATTEMPT.jobRef,
      attemptedDescription: "bad",
      message: "Invalid description."
    });
    expect(invalid).toBe(invalidController.read());
    expect(Object.isFrozen(invalid)).toBe(true);

    const controller = createJobDescriptionUpdateController({
      status: "saved", jobRef: ATTEMPT.jobRef, description: ATTEMPT.description
    });
    const saved = controller.read();
    const listener = vi.fn();
    const release = controller.subscribe(listener);
    if (saved.status !== "saved") throw new Error("Expected saved feedback.");
    const cleared = controller.clearResolved(saved);
    expect(cleared).toBe(controller.read());
    expect(Object.isFrozen(cleared)).toBe(true);
    expect(cleared).toEqual({ status: "idle" });
    expect(controller.clearResolvedFeedback()).toEqual({ status: "idle" });
    expect(listener).toHaveBeenCalledOnce();
    release();
  });

  it("keeps idle clearing inert and rejects mismatched success", () => {
    const idle = createJobDescriptionUpdateController();
    const listener = vi.fn();
    const release = idle.subscribe(listener);
    expect(idle.clearResolvedFeedback()).toBe(idle.read());
    expect(listener).not.toHaveBeenCalled();
    release();

    const controller = createJobDescriptionUpdateController();
    const preparing = controller.beginPreparation(idleCandidate(controller), ATTEMPT)!;
    const running = controller.recordHandoff(preparing)!;
    const settlementListener = vi.fn();
    const releaseSettlement = controller.subscribe(settlementListener);
    expect(controller.recordResult(running, {
      kind: "success",
      description: requireJobDescription("Other", "Other description")
    })).toBeUndefined();
    expect(controller.read()).toBe(running);
    expect(settlementListener).not.toHaveBeenCalled();
    releaseSettlement();
  });

  it("records preparation failure and cancellation after reconciliation", () => {
    const initial = createJobDescriptionUpdateController();
    const preparing = initial.beginPreparation(idleCandidate(initial), ATTEMPT)!;
    expect(initial.recordPreparationFailure(preparing, "No request.")).toMatchObject({
      status: "invalid"
    });
    const recoveryController = createJobDescriptionUpdateController({
      status: "unconfirmed", ...ATTEMPT, message: "Earlier outcome."
    });
    const recovery = recoveryController.read();
    if (recovery.status !== "unconfirmed") throw new Error("Expected recovery.");
    const observed = recoveryController.reconcileObservation(recovery, TARGET, requireJobDescription("Current", "Another value"))!;
    const prepared = recoveryController.beginPreparation(observed, ATTEMPT)!;
    expect(recoveryController.cancelPreparation(prepared)).toEqual({ status: "idle" });
  });

  it("settles rejection and unknown outcomes semantically", () => {
    const controller = createJobDescriptionUpdateController();
    const preparing = controller.beginPreparation(idleCandidate(controller), ATTEMPT)!;
    const running = controller.recordHandoff(preparing)!;
    expect(controller.recordResult(running, {
      kind: "rejected", httpStatus: 409, summary: "Conflict"
    })).toMatchObject({ status: "invalid", attemptedDescription: ATTEMPT.description });
    const unknownController = createJobDescriptionUpdateController();
    const unknownPreparing = unknownController.beginPreparation(idleCandidate(unknownController), ATTEMPT)!;
    const unknownRunning = unknownController.recordHandoff(unknownPreparing)!;
    expect(unknownController.recordResult(unknownRunning, {
      kind: "unconfirmed", message: "No outcome."
    })).toMatchObject({ status: "unconfirmed", message: "No outcome." });
  });

  it("rejects stale candidates silently", () => {
    const controller = createJobDescriptionUpdateController();
    const preparing = controller.beginPreparation(idleCandidate(controller), ATTEMPT)!;
    const stale = { ...preparing };
    const listener = vi.fn();
    const release = controller.subscribe(listener);
    expect(controller.recordPreparationFailure(stale, "stale")).toBeUndefined();
    expect(controller.recordHandoff(stale)).toBeUndefined();
    expect(listener).not.toHaveBeenCalled();
    release();
  });

  it("supports pause, exact resume, discard, and observation", () => {
    const source = createJobDescriptionUpdateController();
    const preparing = source.beginPreparation(idleCandidate(source), ATTEMPT)!;
    const running = source.recordHandoff(preparing)!;
    const unconfirmed = source.recordResult(running, { kind: "unconfirmed", message: "Unknown." })!;
    if (unconfirmed.status !== "unconfirmed") throw new Error("Expected recovery.");
    const stopped = source.stopTracking(unconfirmed)!;
    expect(source.resumeTracking(stopped, { ...TARGET, jobRef: requireJobRef("Other", "job:other") })).toBeUndefined();
    const resumed = source.resumeTracking(stopped, TARGET)!;
    const observed = source.reconcileObservation(resumed, TARGET, ATTEMPT.description);
    expect(observed).toMatchObject({ status: "observed", jobRef: ATTEMPT.jobRef });

    const discardController = createJobDescriptionUpdateController(stopped);
    const discarded = discardController.discardRecovery(stopped);
    expect(discarded).toBe(discardController.read());
    expect(Object.isFrozen(discarded)).toBe(true);
    expect(discarded).toEqual({ status: "idle" });
  });

  it("retains unknown outcomes on context reset and makes idle reset inert", () => {
    const idle = createJobDescriptionUpdateController();
    const listener = vi.fn();
    const release = idle.subscribe(listener);
    expect(idle.resetForContext("origin-change")).toEqual({ status: "idle" });
    expect(listener).not.toHaveBeenCalled();
    release();
    const controller = createJobDescriptionUpdateController({
      status: "unconfirmed", ...ATTEMPT, message: "Unknown."
    });
    expect(controller.resetForContext("credential-change")).toBe(controller.read());
  });
});
