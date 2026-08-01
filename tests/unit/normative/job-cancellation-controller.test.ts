import { describe, expect, it } from "vitest";

import { requireJobRef } from "../../../src/api/job-ref";
import {
  createJobCancellationController,
  recordJobCancellationHandoff as controllerRecordHandoff,
  transitionJobCancellationRuntime as controllerTransition
} from "../../../src/features/workspace/job-cancellation-controller";
import {
  beginJobCancellationConfirmation,
  jobCancellationProjectScope,
  markJobCancellationRunning,
  prepareJobCancellation,
  recordJobCancellationPortFailure,
  stopWaitingForJobCancellation,
  type JobCancellationAttempt,
  type JobCancellationState
} from "../../../src/features/workspace/job-cancellation-workflow";
import {
  recordJobCancellationHandoff,
  transitionJobCancellationRuntime
} from "../../../src/features/workspace/job-cancellation-runtime";
import { principalRef, projectRef } from "../helpers/public-api-refs";

const ATTEMPT: JobCancellationAttempt = {
  actorRef: principalRef("principal:one"),
  jobRef: requireJobRef("test Job reference", "job:one"),
  apiOrigin: "https://api.example.test",
  credentialRevision: 1,
  projectRef: projectRef("project:alpha")
};
const INTENT = {
  scope: jobCancellationProjectScope(ATTEMPT),
  jobRef: ATTEMPT.jobRef
} as const;

function confirming(state: JobCancellationState = { status: "idle" }) {
  return beginJobCancellationConfirmation(state, INTENT);
}

function preparing(state: JobCancellationState = confirming()) {
  return prepareJobCancellation(state);
}

describe("Job-cancellation controller", () => {
  it("publishes the identity-guarded handoff lifecycle", () => {
    const controller = createJobCancellationController();
    const observed: JobCancellationState["status"][] = [];
    controller.subscribe(() => observed.push(controller.read().status));

    const confirmation = confirming();
    controller.transition(confirmation);
    const prepared = preparing(confirmation);
    controller.transition(prepared);
    const running = markJobCancellationRunning(prepared);
    controller.recordHandoff(prepared, running);
    const stopped = stopWaitingForJobCancellation(running);
    controller.stopWaiting(running, stopped);

    expect(controller.read()).toBe(stopped);
    expect(observed).toEqual([
      "confirming",
      "preparing",
      "running",
      "unconfirmed"
    ]);
  });

  it("admits running state only through the controller handoff", () => {
    const prepared = preparing();
    const running = markJobCancellationRunning(prepared);
    const controller = createJobCancellationController(prepared);

    expect(() => controller.transition(running)).toThrow(
      "requires an admitted request handoff"
    );
    expect(controller.read()).toBe(prepared);

    expect(controller.recordHandoff(prepared, running)).toBe(running);
    expect(controller.read()).toBe(running);
    expect(() => controller.transition({ status: "idle" })).toThrow(
      "must settle or reset"
    );
  });

  it("ignores stale settlement after a retry owns the runtime", () => {
    const firstPrepared = preparing();
    const firstRunning = markJobCancellationRunning(firstPrepared);
    const controller = createJobCancellationController(firstPrepared);
    controller.recordHandoff(firstPrepared, firstRunning);
    const firstStopped = stopWaitingForJobCancellation(firstRunning);
    controller.stopWaiting(firstRunning, firstStopped);

    const retryPrepared = prepareJobCancellation(
      firstStopped,
      jobCancellationProjectScope(firstStopped)
    );
    controller.transition(retryPrepared);
    const retryRunning = markJobCancellationRunning(retryPrepared);
    controller.recordHandoff(retryPrepared, retryRunning);

    const firstFailure = recordJobCancellationPortFailure(firstRunning);
    const retryFailure = recordJobCancellationPortFailure(retryRunning);
    expect(controller.recordSettled(firstRunning, firstFailure)).toBe(
      retryRunning
    );
    expect(controller.read()).toBe(retryRunning);

    expect(controller.recordSettled(retryRunning, retryFailure)).toBe(
      retryFailure
    );
    expect(controller.read()).toBe(retryFailure);
  });

  it("retains unknown-outcome recovery when context resets an active run", () => {
    const prepared = preparing();
    const running = markJobCancellationRunning(prepared);
    const controller = createJobCancellationController(prepared);
    controller.recordHandoff(prepared, running);

    expect(controller.resetForContext()).toMatchObject({
      ...ATTEMPT,
      status: "unconfirmed"
    });
    expect(controller.read()).toMatchObject({
      ...ATTEMPT,
      status: "unconfirmed"
    });
  });

  it("keeps the legacy runtime path as a compatibility facade", () => {
    expect(transitionJobCancellationRuntime).toBe(controllerTransition);
    expect(recordJobCancellationHandoff).toBe(controllerRecordHandoff);
  });
});
