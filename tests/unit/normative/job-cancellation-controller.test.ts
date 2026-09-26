import { describe, expect, it, vi } from "vitest";

import {
  JOB_LIST_RESPONSE_SCHEMA_ID
} from "../../../src/api/job-list";
import { requireJobRef } from "../../../src/api/job-ref";
import {
  createJobCancellationController,
  jobCancellationProjectScope,
  recordJobCancellationHandoff as controllerRecordHandoff,
  transitionJobCancellationRuntime as controllerTransition,
  type JobCancellationAttempt,
  type JobCancellationContext,
  type JobCancellationState
} from "../../../src/features/workspace/job-cancellation-controller";
import {
  beginJobCancellationConfirmation,
  markJobCancellationRunning,
  prepareJobCancellation,
  stopTrackingJobCancellation
} from "../../../src/features/workspace/job-cancellation-workflow";
import {
  recordJobCancellationHandoff,
  transitionJobCancellationRuntime
} from "../../../src/features/workspace/job-cancellation-runtime";
import type { JobListState } from "../../../src/features/workspace/job-list-state";
import { principalRef, projectRef } from "../helpers/public-api-refs";
import { jobSnapshot } from "../helpers/job-snapshot";

const ATTEMPT: JobCancellationAttempt = {
  actorRef: principalRef("principal:one"),
  expectedJob: jobSnapshot({
    submitterRef: principalRef("principal:submitter"),
    jobRef: requireJobRef("test Job reference", "job:one"),
    projectRef: projectRef("project:alpha")
  }),
  jobRef: requireJobRef("test Job reference", "job:one"),
  apiOrigin: "https://api.example.test",
  credentialRevision: 1,
  projectRef: projectRef("project:alpha")
};
const SCOPE = jobCancellationProjectScope(ATTEMPT);
const INTENT = {
  scope: SCOPE,
  expectedJob: ATTEMPT.expectedJob,
  jobRef: ATTEMPT.jobRef
} as const;

function confirming() {
  const state = beginJobCancellationConfirmation({ status: "idle" }, INTENT);
  if (state.status !== "confirming") {
    throw new Error("Expected confirming cancellation fixture.");
  }
  return state;
}

function preparing() {
  return prepareJobCancellation(confirming());
}

function unconfirmed(): Extract<JobCancellationState, { status: "unconfirmed" }> {
  return { ...ATTEMPT, status: "unconfirmed", message: "Unknown outcome." };
}

function notTracked() {
  const state = stopTrackingJobCancellation(unconfirmed());
  if (state.status !== "not-tracked") {
    throw new Error("Expected stopped cancellation fixture.");
  }
  return state;
}

function context(): JobCancellationContext {
  return {
    apiOrigin: SCOPE.apiOrigin,
    actorRef: SCOPE.principalRef,
    scope: SCOPE,
    selectedJob: undefined,
    credentialReady: true,
    credentialImportRunning: false
  };
}

function cancelledList(): JobListState {
  return {
    status: "success",
    ...SCOPE,
    httpStatus: 200,
    cursorHistory: [],
    response: {
      schemaId: JOB_LIST_RESPONSE_SCHEMA_ID,
      projectRef: SCOPE.projectRef,
      nextCursor: null,
      jobs: [jobSnapshot({ ...ATTEMPT.expectedJob, state: "cancelled" })]
    }
  };
}

describe("Job-cancellation controller", () => {
  it("exposes only semantic mutation authority", () => {
    const controller = createJobCancellationController();
    expect(controller).not.toHaveProperty("publish");
    expect(controller).not.toHaveProperty("revise");
    expect(controller).not.toHaveProperty("transition");
  });

  it("rejects running initial state", () => {
    const prepared = preparing();
    expect(() => createJobCancellationController({
      ...prepared,
      status: "running"
    })).toThrow("requires an admitted request handoff");
  });

  it("constructs handoff, result, port failure, and Stop-waiting outcomes", () => {
    const prepared = preparing();
    const controller = createJobCancellationController(prepared);
    const running = controller.recordHandoff(prepared);
    if (running === undefined) throw new Error("Expected running cancellation.");
    expect(controller.read()).toBe(running);

    const stopped = controller.stopWaiting(running);
    expect(stopped).toMatchObject({ status: "unconfirmed", ...ATTEMPT });

    const retryPrepared = controller.prepareRetry(context());
    if (retryPrepared === undefined) throw new Error("Expected retry preparation.");
    const retryRunning = controller.recordHandoff(retryPrepared);
    if (retryRunning === undefined) throw new Error("Expected retry handoff.");
    const result = controller.recordResult(retryRunning, {
      status: "unconfirmed",
      cause: "network-error",
      message: "Lost response."
    });
    expect(result).toMatchObject({ status: "unconfirmed", ...ATTEMPT });

    const portPrepared = controller.prepareRetry(context());
    if (portPrepared === undefined) throw new Error("Expected retry preparation.");
    const portRunning = controller.recordHandoff(portPrepared);
    if (portRunning === undefined) throw new Error("Expected retry handoff.");
    expect(controller.recordPortFailure(portRunning)).toMatchObject({
      status: "unconfirmed",
      ...ATTEMPT
    });
  });

  it("owns preparation failure, cancellation, pause, resume, and discard", () => {
    const initial = preparing();
    const failedController = createJobCancellationController(initial);
    expect(failedController.recordPreparationFailure(initial, {
      initial: "Initial failed.",
      retry: "Retry failed."
    })).toMatchObject({ status: "invalid", message: "Initial failed." });

    const cancelledController = createJobCancellationController(initial);
    expect(cancelledController.cancelPreparation(initial)).toEqual({ status: "idle" });

    const uncertain = unconfirmed();
    const recoveryController = createJobCancellationController(uncertain);
    const paused = recoveryController.stopTracking(uncertain);
    if (paused === undefined) throw new Error("Expected paused recovery.");
    expect(recoveryController.resumeTracking(paused, {
      apiOrigin: ATTEMPT.apiOrigin,
      actorRef: ATTEMPT.actorRef,
      credentialImportRunning: true
    })).toBeUndefined();
    const resumed = recoveryController.resumeTracking(paused, {
      apiOrigin: ATTEMPT.apiOrigin,
      actorRef: ATTEMPT.actorRef,
      credentialImportRunning: false
    });
    expect(resumed?.status).toBe("unconfirmed");

    const discardController = createJobCancellationController(paused);
    expect(discardController.discardRecovery(paused)).toEqual({ status: "idle" });
  });

  it("accepts observed cancellation only from current list evidence", () => {
    const uncertain = unconfirmed();
    const controller = createJobCancellationController(uncertain);
    expect(controller.acceptObservedCancellation(
      uncertain,
      context(),
      cancelledList()
    )).toEqual({ status: "idle" });

    const stale = createJobCancellationController(uncertain);
    expect(stale.acceptObservedCancellation(uncertain, {
      ...context(),
      scope: { ...SCOPE, credentialRevision: 2 }
    }, cancelledList())).toBeUndefined();
    expect(stale.read()).toBe(uncertain);
  });

  it("reconciles confirmation only from its Project list", () => {
    const confirmation = confirming();
    const controller = createJobCancellationController(confirmation);
    controller.reconcileListObservation(
      { ...SCOPE, projectRef: projectRef("project:other") },
      [{ jobRef: ATTEMPT.jobRef, state: "cancelled" }],
      true
    );
    expect(controller.read()).toBe(confirmation);

    expect(controller.reconcileListObservation(
      SCOPE,
      [{ jobRef: ATTEMPT.jobRef, state: "cancelled" }],
      false
    )).toEqual({ status: "idle" });

    const absent = confirming();
    const absentController = createJobCancellationController(absent);
    expect(absentController.reconcileListObservation(SCOPE, [], true))
      .toEqual({ status: "idle" });
  });

  it("publishes a stopped-cancellation reconciliation only once", () => {
    const controller = createJobCancellationController(notTracked());
    const listener = vi.fn();
    controller.subscribe(listener);

    controller.reconcileStopped(context(), cancelledList());
    expect(controller.read()).toEqual({ status: "idle" });
    controller.reconcileStopped(context(), cancelledList());
    expect(listener).toHaveBeenCalledOnce();
  });

  it("keeps stale candidates inert and silent", () => {
    const current = preparing();
    const controller = createJobCancellationController(current);
    const listener = vi.fn();
    controller.subscribe(listener);
    const staleConfirmation = confirming();
    const stalePreparing = preparing();
    const staleRunning = markJobCancellationRunning(stalePreparing);
    const staleUnconfirmed = unconfirmed();
    const staleNotTracked = notTracked();

    expect(controller.dismissConfirmation(staleConfirmation)).toBeUndefined();
    expect(controller.recordPreparationFailure(stalePreparing, {
      initial: "Initial failed.",
      retry: "Retry failed."
    })).toBeUndefined();
    expect(controller.cancelPreparation(stalePreparing)).toBeUndefined();
    expect(controller.recordHandoff(stalePreparing)).toBeUndefined();
    expect(controller.recordResult(staleRunning, {
      status: "unconfirmed",
      cause: "network-error",
      message: "Lost."
    })).toBeUndefined();
    expect(controller.recordPortFailure(staleRunning)).toBeUndefined();
    expect(controller.stopWaiting(staleRunning)).toBeUndefined();
    expect(controller.stopTracking(staleUnconfirmed)).toBeUndefined();
    expect(controller.resumeTracking(staleNotTracked, {
      apiOrigin: ATTEMPT.apiOrigin,
      actorRef: ATTEMPT.actorRef,
      credentialImportRunning: false
    })).toBeUndefined();
    expect(controller.acceptObservedCancellation(
      staleUnconfirmed,
      context(),
      cancelledList()
    )).toBeUndefined();
    expect(controller.discardRecovery(staleNotTracked)).toBeUndefined();
    expect(controller.read()).toBe(current);
    expect(listener).not.toHaveBeenCalled();
  });

  it("retains unknown-outcome recovery when context resets an active run", () => {
    const prepared = preparing();
    const controller = createJobCancellationController(prepared);
    controller.recordHandoff(prepared);
    expect(controller.resetForContext()).toMatchObject({
      ...ATTEMPT,
      status: "unconfirmed"
    });
  });

  it("keeps legacy pure runtime imports as compatibility facades", () => {
    expect(transitionJobCancellationRuntime).toBe(controllerTransition);
    expect(recordJobCancellationHandoff).toBe(controllerRecordHandoff);
  });
});
