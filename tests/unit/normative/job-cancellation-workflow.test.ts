import { describe, expect, it } from "vitest";
import { JOB_CANCELLATION_RESPONSE_SCHEMA_ID } from "../../../src/api/contract";
import { requireJobRef } from "../../../src/api/job-ref";
import {
  requireJobCancellationOperationRef
} from "../../../src/api/job-cancellation-operation-ref";
import { requirePrincipalRef } from "../../../src/api/principal-ref";
import { requireProjectRef } from "../../../src/api/project-ref";
import { requireSha256Fingerprint } from "../../../src/api/sha256-fingerprint";

import {
  acceptCancelledJobWithoutReceipt,
  beginJobCancellationConfirmation,
  cancelJobCancellationPreparation,
  dismissJobCancellationConfirmation,
  hasUnresolvedJobCancellationEvidence,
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
  transitionJobCancellationRuntime,
  unpinJobCancellationEvidence
} from "../../../src/features/workspace/job-cancellation-runtime";

const ATTEMPT: JobCancellationAttempt = {
  actorRef: "principal:one",
  jobRef: requireJobRef("test Job reference", "job:one"),
  apiOrigin: "https://api.example.test",
  credentialRevision: 1,
  projectRef: requireProjectRef("test Project", "project:alpha")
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
  it("owns workflow, active handoff, and evidence as one runtime transition", () => {
    const preparing = prepareJobCancellation(confirming());
    const running = markJobCancellationRunning(preparing);
    const pending = { outcome: "pending" };
    let runtime = transitionJobCancellationRuntime(
      createJobCancellationRuntime<typeof pending>(),
      preparing
    );

    runtime = recordJobCancellationHandoff(
      runtime,
      preparing,
      running,
      pending,
      7
    );
    expect(runtime).toEqual({
      workflow: running,
      evidence: {
        latest: { snapshot: pending, mutationRunId: 7 },
        unresolved: { snapshot: pending, mutationRunId: 7 }
      },
      activeHandoffRunId: 7
    });

    const stopped = stopWaitingForJobCancellation(running);
    runtime = stopWaitingForJobCancellationRuntime(
      runtime,
      running,
      stopped,
      () => ({ outcome: "stopped" })
    );
    expect(runtime.workflow).toBe(stopped);
    expect(runtime.activeHandoffRunId).toBeUndefined();
    expect(runtime.evidence?.latest.snapshot.outcome).toBe("stopped");
    expect(runtime.evidence?.unresolved?.snapshot.outcome).toBe("stopped");
  });

  it("admits running state only through an evidence-bearing handoff", () => {
    const preparing = prepareJobCancellation(confirming());
    const running = markJobCancellationRunning(preparing);
    const runtime = transitionJobCancellationRuntime(
      createJobCancellationRuntime(),
      preparing
    );

    expect(() => transitionJobCancellationRuntime(runtime, running)).toThrow(
      "requires an admitted request handoff"
    );
  });

  it("retains original uncertainty through retry and resolves it atomically", () => {
    const firstPreparing = prepareJobCancellation(confirming());
    const firstRunning = markJobCancellationRunning(firstPreparing);
    let runtime = recordJobCancellationHandoff(
      transitionJobCancellationRuntime(
        createJobCancellationRuntime<{ outcome: string }>(),
        firstPreparing
      ),
      firstPreparing,
      firstRunning,
      { outcome: "first-pending" },
      1
    );
    const firstStopped = stopWaitingForJobCancellation(firstRunning);
    runtime = stopWaitingForJobCancellationRuntime(
      runtime,
      firstRunning,
      firstStopped,
      (snapshot) => snapshot
    );

    const retryPreparing = prepareJobCancellation(firstStopped, RETRY_SCOPE);
    const retryRunning = markJobCancellationRunning(retryPreparing);
    runtime = recordJobCancellationHandoff(
      transitionJobCancellationRuntime(runtime, retryPreparing),
      retryPreparing,
      retryRunning,
      { outcome: "retry-pending" },
      2
    );
    const retryFailed = recordJobCancellationPortFailure(retryRunning);
    runtime = recordJobCancellationSettled(
      runtime,
      retryRunning,
      retryFailed,
      { outcome: "retry-unconfirmed" },
      2
    );

    expect(runtime.evidence).toEqual({
      latest: {
        snapshot: { outcome: "retry-unconfirmed" },
        mutationRunId: 2
      },
      unresolved: {
        snapshot: { outcome: "first-pending" },
        mutationRunId: 1
      }
    });
    const resolved = unpinJobCancellationEvidence(runtime, { status: "idle" });
    expect(resolved.workflow).toEqual({ status: "idle" });
    expect(resolved.evidence?.unresolved).toBeUndefined();
  });

  it("keeps unresolved runtime evidence while context reset changes workflow", () => {
    const preparing = prepareJobCancellation(confirming());
    const running = markJobCancellationRunning(preparing);
    const runtime = recordJobCancellationHandoff(
      transitionJobCancellationRuntime(
        createJobCancellationRuntime<{ outcome: string }>(),
        preparing
      ),
      preparing,
      running,
      { outcome: "pending" },
      4
    );

    const reset = resetJobCancellationRuntimeForContext(
      runtime,
      "origin-change"
    );
    expect(reset.workflow).toMatchObject({ status: "unconfirmed", ...ATTEMPT });
    expect(reset.evidence).toBe(runtime.evidence);
    expect(reset.activeHandoffRunId).toBeUndefined();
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
        operationRef: requireJobCancellationOperationRef(
          "test cancellation operation reference",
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
    expect(hasUnresolvedJobCancellationEvidence(stopped)).toBe(true);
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
    expect(resetJobCancellationForContextChange(
      initialPreparing,
      "origin-change"
    )).toEqual({ status: "idle" });
    expect(resetJobCancellationForContextChange(
      retryPreparing,
      "origin-change"
    )).toMatchObject({ ...ATTEMPT, status: "unconfirmed" });
    expect(resetJobCancellationForContextChange(
      markJobCancellationRunning(initialPreparing),
      "origin-change"
    )).toMatchObject({ ...ATTEMPT, status: "unconfirmed" });
    expect(resetJobCancellationForContextChange(
      markJobCancellationRunning(retryPreparing),
      "origin-change"
    )).toMatchObject({
      ...ATTEMPT,
      status: "unconfirmed",
      message: expect.stringMatching(/earlier cancellation remains unconfirmed/)
    });

    const stopped = stopTrackingJobCancellation(unconfirmed());
    expect(resetJobCancellationForContextChange(
      stopped,
      "origin-change"
    )).toBe(stopped);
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
