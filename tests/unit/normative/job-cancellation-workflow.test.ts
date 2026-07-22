import { jobCancellationOperationRef, projectRef } from "../helpers/public-api-refs";
import { describe, expect, it } from "vitest";
import { JOB_CANCELLATION_RESPONSE_SCHEMA_ID } from "../../../src/api/contract";
import { requireJobRef } from "../../../src/api/job-ref";
import { requirePrincipalRef } from "../../../src/api/principal-ref";
import { requireSha256Fingerprint } from "../../../src/api/sha256-fingerprint";

import {
  acceptCancelledJobWithoutReceipt,
  beginJobCancellationConfirmation,
  cancelJobCancellationPreparation,
  dismissJobCancellationConfirmation,
  jobCancellationHasTabLocalRecovery,
  jobCancellationIsRetry,
  jobCancellationCanBeginConfirmation,
  jobCancellationLifecycleIsCancelled,
  jobCancellationProjectScope,
  jobCancellationRetryBlock,
  markJobCancellationRunning,
  prepareJobCancellation,
  recordJobCancellationPortFailure,
  recordJobCancellationPreparationFailure,
  recordJobCancellationResult,
  reconcileStoppedJobCancellation,
  clearJobCancellationFeedbackOutsideScope,
  resetJobCancellationForContextChange,
  resumeTrackingJobCancellation,
  stopTrackingJobCancellation,
  stopWaitingForJobCancellation,
  type JobCancellationAttempt,
  type JobCancellationState
} from "../../../src/features/workspace/job-cancellation-workflow";
import {
  createJobCancellationRuntime,
  recordJobCancellationHandoff,
  recordJobCancellationSettled,
  resetJobCancellationRuntimeForContext,
  stopWaitingForJobCancellationRuntime,
  transitionJobCancellationRuntime
} from "../../../src/features/workspace/job-cancellation-runtime";

const ATTEMPT: JobCancellationAttempt = {
  actorRef: "principal:one",
  jobRef: requireJobRef("test Job reference", "job:one"),
  apiOrigin: "https://api.example.test",
  credentialRevision: 1,
  projectRef: projectRef("project:alpha")
};
const INTENT = {
  scope: {
    apiOrigin: ATTEMPT.apiOrigin,
    credentialRevision: ATTEMPT.credentialRevision,
    principalRef: ATTEMPT.actorRef,
    projectRef: ATTEMPT.projectRef
  },
  jobRef: ATTEMPT.jobRef
} as const;
const RETRY_SCOPE = jobCancellationProjectScope(ATTEMPT);

function confirming(state: JobCancellationState = { status: "idle" }) {
  return beginJobCancellationConfirmation(state, INTENT);
}

function unconfirmed(): JobCancellationState {
  return stopWaitingForJobCancellation(
    markJobCancellationRunning(prepareJobCancellation(confirming()))
  );
}

describe("Job-cancellation workflow", () => {
  it("owns the active handoff and stop-waiting transition", () => {
    const preparing = prepareJobCancellation(confirming());
    const running = markJobCancellationRunning(preparing);
    let runtime = transitionJobCancellationRuntime(
      createJobCancellationRuntime(),
      preparing
    );

    runtime = recordJobCancellationHandoff(
      runtime,
      preparing,
      running,
      7
    );
    expect(runtime).toEqual({
      workflow: running,
      activeHandoffRunId: 7
    });

    const stopped = stopWaitingForJobCancellation(running);
    runtime = stopWaitingForJobCancellationRuntime(
      runtime,
      running,
      stopped
    );
    expect(runtime).toEqual({ workflow: stopped });
  });

  it("admits running state only through a request handoff", () => {
    const preparing = prepareJobCancellation(confirming());
    const running = markJobCancellationRunning(preparing);
    const runtime = transitionJobCancellationRuntime(
      createJobCancellationRuntime(),
      preparing
    );

    expect(() => transitionJobCancellationRuntime(runtime, running)).toThrow(
      "requires an admitted request handoff"
    );

    const active = recordJobCancellationHandoff(
      runtime,
      preparing,
      running,
      1
    );
    expect(() => transitionJobCancellationRuntime(
      active,
      { status: "idle" }
    )).toThrow();
  });

  it("ignores stale settlements and settles only the active run", () => {
    const firstPreparing = prepareJobCancellation(confirming());
    const firstRunning = markJobCancellationRunning(firstPreparing);
    let runtime = recordJobCancellationHandoff(
      transitionJobCancellationRuntime(
        createJobCancellationRuntime(),
        firstPreparing
      ),
      firstPreparing,
      firstRunning,
      1
    );
    const firstStopped = stopWaitingForJobCancellation(firstRunning);
    runtime = stopWaitingForJobCancellationRuntime(
      runtime,
      firstRunning,
      firstStopped
    );

    const retryPreparing = prepareJobCancellation(firstStopped, RETRY_SCOPE);
    const retryRunning = markJobCancellationRunning(retryPreparing);
    runtime = recordJobCancellationHandoff(
      transitionJobCancellationRuntime(runtime, retryPreparing),
      retryPreparing,
      retryRunning,
      2
    );
    const firstFailed = recordJobCancellationPortFailure(firstRunning);
    const retryFailed = recordJobCancellationPortFailure(retryRunning);

    expect(recordJobCancellationSettled(
      runtime,
      firstRunning,
      firstFailed,
      1
    )).toBe(runtime);
    expect(recordJobCancellationSettled(
      runtime,
      retryRunning,
      retryFailed,
      1
    )).toBe(runtime);
    expect(recordJobCancellationSettled(
      runtime,
      retryRunning,
      retryFailed,
      2
    )).toEqual({ workflow: retryFailed });
  });

  it("retains cancellation recovery while context reset ends the active run", () => {
    const preparing = prepareJobCancellation(confirming());
    const running = markJobCancellationRunning(preparing);
    const runtime = recordJobCancellationHandoff(
      transitionJobCancellationRuntime(
        createJobCancellationRuntime(),
        preparing
      ),
      preparing,
      running,
      4
    );

    const reset = resetJobCancellationRuntimeForContext(runtime);
    expect(reset.workflow).toMatchObject({ status: "unconfirmed", ...ATTEMPT });
    expect("activeHandoffRunId" in reset).toBe(false);
  });

  it("owns exact retry admission for the retained cancellation attempt", () => {
    const context = {
      apiOrigin: ATTEMPT.apiOrigin,
      actorRef: ATTEMPT.actorRef,
      projectRef: ATTEMPT.projectRef,
      credentialImportOpen: false,
      credentialReady: true
    };

    expect(jobCancellationRetryBlock(ATTEMPT, context)).toBeNull();
    expect(jobCancellationRetryBlock(ATTEMPT, {
      ...context,
      apiOrigin: "https://other-api.example.test"
    })).toBe("api-origin");
    expect(jobCancellationRetryBlock(ATTEMPT, {
      ...context,
      actorRef: "principal:other"
    })).toBe("actor");
    expect(jobCancellationRetryBlock(ATTEMPT, {
      ...context,
      projectRef: "project:other" as typeof ATTEMPT.projectRef
    })).toBe("project");
    expect(jobCancellationRetryBlock(ATTEMPT, {
      ...context,
      credentialImportOpen: true
    })).toBe("credential-import");
    expect(jobCancellationRetryBlock(ATTEMPT, {
      ...context,
      credentialReady: false
    })).toBe("credential-not-ready");
  });

  it("records definitive outcomes only after request handoff", () => {
    const running = markJobCancellationRunning(
      prepareJobCancellation(confirming())
    );
    expect(recordJobCancellationResult(running, {
      status: "rejected",
      cause: "authentication-failure",
      httpStatus: 401,
      problem: { status: 401, title: "Denied" },
      problemSource: "problem-json"
    })).toMatchObject({
      ...ATTEMPT,
      status: "rejected",
      httpStatus: 401,
      message: expect.stringMatching(/not accepted/)
    });
    expect(recordJobCancellationResult(running, {
      status: "rejected",
      cause: "request-headers-too-large",
      httpStatus: 431,
      problem: { status: 431, title: "Request headers too large" },
      problemSource: "problem-json"
    })).toMatchObject({
      ...ATTEMPT,
      status: "rejected",
      httpStatus: 431,
      message: expect.stringMatching(/headers were too large/)
    });
    expect(recordJobCancellationResult(running, {
      status: "unconfirmed",
      cause: "network-error",
      message: "lost"
    })).toMatchObject({ ...ATTEMPT, status: "unconfirmed" });
  });

  it("carries prior uncertainty through every retry phase", () => {
    const retryPreparing = prepareJobCancellation(unconfirmed(), {
      ...RETRY_SCOPE,
      credentialRevision: RETRY_SCOPE.credentialRevision + 1
    });
    expect(jobCancellationIsRetry(retryPreparing)).toBe(true);
    expect(retryPreparing.credentialRevision).toBe(2);
    const rebasedAttempt = { ...ATTEMPT, credentialRevision: 2 };
    const retryRunning = markJobCancellationRunning(retryPreparing);
    expect(jobCancellationIsRetry(retryRunning)).toBe(true);
    expect(recordJobCancellationResult(retryRunning, {
      status: "rejected",
      cause: "denied",
      httpStatus: 403,
      problem: { status: 403, title: "Different principal" },
      problemSource: "problem-json"
    })).toMatchObject({
      ...rebasedAttempt,
      status: "unconfirmed",
      message: expect.stringMatching(/earlier cancellation remains unconfirmed/)
    });
    expect(recordJobCancellationPortFailure(retryRunning)).toMatchObject({
      ...rebasedAttempt,
      status: "unconfirmed",
      message: expect.stringMatching(/earlier cancellation remains unconfirmed/)
    });
    expect(stopWaitingForJobCancellation(retryRunning)).toMatchObject({
      ...rebasedAttempt,
      status: "unconfirmed",
      message: expect.stringMatching(/earlier cancellation remains unconfirmed/)
    });
    expect(recordJobCancellationResult(retryRunning, {
      status: "committed",
      httpStatus: 200,
      response: {
        schemaId: JOB_CANCELLATION_RESPONSE_SCHEMA_ID,
        actorRef: requirePrincipalRef("test principal", "principal:one"),
        cancelledAt: "2026-07-15T00:00:00Z",
        jobRef: ATTEMPT.jobRef,
        operationRef: jobCancellationOperationRef(
          `job_cancellation:sha256:${"c".repeat(64)}`
        ),
        replayed: true,
        requestFingerprint: requireSha256Fingerprint(
          "test fingerprint",
          `sha256:${"a".repeat(64)}`
        ),
        state: "cancelled"
      }
    })).toMatchObject({ ...rebasedAttempt, status: "committed" });
  });

  it("distinguishes initial and retry preparation failures", () => {
    const initial = prepareJobCancellation(confirming());
    expect(recordJobCancellationPreparationFailure(
      initial,
      "No request was sent.",
      "unused"
    )).toEqual({ ...ATTEMPT, status: "invalid", message: "No request was sent." });
    expect(cancelJobCancellationPreparation(initial)).toEqual({ status: "idle" });

    const retry = prepareJobCancellation(unconfirmed(), RETRY_SCOPE);
    expect(recordJobCancellationPreparationFailure(
      retry,
      "unused",
      "Earlier uncertainty retained."
    )).toEqual({
      ...ATTEMPT,
      status: "unconfirmed",
      message: "Earlier uncertainty retained."
    });
    expect(cancelJobCancellationPreparation(retry)).toMatchObject({
      ...ATTEMPT,
      status: "unconfirmed"
    });
  });

  it("requires stopped recovery to be discarded before another confirmation", () => {
    const stopped = stopTrackingJobCancellation(unconfirmed());
    const nextIntent = {
      ...INTENT,
      jobRef: requireJobRef("test Job reference", "job:two")
    };
    expect(() => beginJobCancellationConfirmation(stopped, nextIntent))
      .toThrow("while not-tracked");
    expect(dismissJobCancellationConfirmation(stopped)).toBe(stopped);
  });

  it("keeps exact attempt identity through stop and resume", () => {
    const uncertain = unconfirmed();
    const stopped = stopTrackingJobCancellation(uncertain);
    expect(jobCancellationHasTabLocalRecovery(stopped)).toBe(true);
    expect(resumeTrackingJobCancellation(
      stopped,
      "https://other-api.example.test",
      ATTEMPT.actorRef
    )).toBe(stopped);
    expect(resumeTrackingJobCancellation(
      stopped,
      ATTEMPT.apiOrigin,
      "principal:different"
    )).toBe(stopped);
    expect(resumeTrackingJobCancellation(
      stopped,
      ATTEMPT.apiOrigin,
      ATTEMPT.actorRef
    )).toMatchObject({ ...ATTEMPT, status: "unconfirmed" });
  });

  it("requires an exact cancelled observation before discarding recovery", () => {
    const uncertain = unconfirmed();
    const exact = { ...ATTEMPT, state: "cancelled" as const };
    expect(jobCancellationLifecycleIsCancelled(uncertain, exact)).toBe(true);
    expect(acceptCancelledJobWithoutReceipt(uncertain, exact)).toEqual({
      status: "idle"
    });
    for (const observation of [
      { ...exact, apiOrigin: "https://other-api.example.test" },
      { ...exact, projectRef: "project:other" as typeof ATTEMPT.projectRef },
      { ...exact, jobRef: requireJobRef("test Job reference", "job:other") },
      { ...exact, state: "submitted" as const }
    ]) {
      expect(jobCancellationLifecycleIsCancelled(
        uncertain,
        observation
      )).toBe(false);
      expect(() => acceptCancelledJobWithoutReceipt(
        uncertain,
        observation
      )).toThrow("exact cancelled lifecycle observation");
    }
    const stopped = stopTrackingJobCancellation(uncertain);
    expect(reconcileStoppedJobCancellation(stopped, exact)).toEqual({
      status: "idle"
    });
    expect(reconcileStoppedJobCancellation(
      stopped,
      { ...exact, state: "submitted" }
    )).toBe(stopped);
  });

  it("owns context interruption for every in-flight phase", () => {
    const initialPreparing = prepareJobCancellation(confirming());
    const retryPreparing = prepareJobCancellation(unconfirmed(), RETRY_SCOPE);
    expect(resetJobCancellationForContextChange(initialPreparing))
      .toEqual({ status: "idle" });
    expect(resetJobCancellationForContextChange(retryPreparing))
      .toMatchObject({ ...ATTEMPT, status: "unconfirmed" });
    expect(resetJobCancellationForContextChange(
      markJobCancellationRunning(initialPreparing)
    )).toMatchObject({ ...ATTEMPT, status: "unconfirmed" });
    expect(resetJobCancellationForContextChange(
      markJobCancellationRunning(retryPreparing)
    )).toMatchObject({
      ...ATTEMPT,
      status: "unconfirmed",
      message: expect.stringMatching(/earlier cancellation remains unconfirmed/)
    });

    const stopped = stopTrackingJobCancellation(unconfirmed());
    expect(resetJobCancellationForContextChange(stopped)).toBe(stopped);
  });

  it("keeps only current feedback while preserving active work and recovery", () => {
    const exactScope = { ...RETRY_SCOPE, jobRef: ATTEMPT.jobRef };
    const preparing = prepareJobCancellation(confirming());
    const rejected = {
      ...ATTEMPT,
      status: "rejected" as const,
      httpStatus: 403,
      message: "Denied."
    };
    expect(clearJobCancellationFeedbackOutsideScope(rejected, exactScope))
      .toBe(rejected);
    expect(clearJobCancellationFeedbackOutsideScope(rejected, {
      ...exactScope,
      jobRef: requireJobRef("other Job", "job:other")
    })).toEqual({ status: "idle" });
    expect(clearJobCancellationFeedbackOutsideScope(confirming(), undefined))
      .toEqual({ status: "idle" });
    expect(clearJobCancellationFeedbackOutsideScope(preparing, undefined))
      .toBe(preparing);
    const recovery = unconfirmed();
    expect(clearJobCancellationFeedbackOutsideScope(recovery, undefined))
      .toBe(recovery);
    expect(resetJobCancellationForContextChange(rejected))
      .toEqual({ status: "idle" });
  });

  it("rejects impossible transition sources", () => {
    expect(() => prepareJobCancellation({ status: "idle" })).toThrow(
      "Cannot prepare Job cancellation"
    );
    expect(() => stopTrackingJobCancellation({ status: "idle" })).toThrow(
      "Cannot stop tracking Job cancellation"
    );
    expect(() => beginJobCancellationConfirmation(
      markJobCancellationRunning(prepareJobCancellation(confirming())),
      { ...INTENT, jobRef: requireJobRef("test Job reference", "job:two") }
    )).toThrow("Cannot begin Job-cancellation confirmation");
  });

  it("owns confirmation transition eligibility", () => {
    expect(jobCancellationCanBeginConfirmation({ status: "idle" }))
      .toBe(true);
    const stopped = stopTrackingJobCancellation(unconfirmed());
    expect(jobCancellationCanBeginConfirmation(stopped))
      .toBe(false);
    for (const state of [
      confirming(),
      prepareJobCancellation(confirming()),
      markJobCancellationRunning(prepareJobCancellation(confirming())),
      unconfirmed()
    ]) {
      expect(jobCancellationCanBeginConfirmation(state))
        .toBe(false);
    }
  });
});
