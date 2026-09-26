import { principalRef, projectRef } from "../helpers/public-api-refs";
import { describe, expect, it } from "vitest";

import { requireJobDescription } from "../../../src/api/job-description";
import { requireJobRef } from "../../../src/api/job-ref";
import {
  cancelJobDescriptionUpdatePreparation,
  discardJobDescriptionUpdateRecovery,
  failJobDescriptionUpdateBeforeHandoff,
  handOffJobDescriptionUpdate,
  jobDescriptionUpdateHasTabLocalRecovery,
  jobDescriptionUpdateLocksContext,
  jobDescriptionUpdateNeedsResolution,
  observeJobDescriptionUpdate,
  prepareJobDescriptionUpdate,
  recordJobDescriptionUpdateRejection,
  recordJobDescriptionUpdateSuccess,
  recordUnconfirmedJobDescriptionUpdate,
  resetJobDescriptionUpdateForContextChange,
  resumeTrackingJobDescriptionUpdate,
  stopTrackingJobDescriptionUpdate
} from "../../../src/features/workspace/job-description-update-controller";
import {
  type JobDescriptionUpdateAttempt,
  type JobDescriptionUpdateTarget
} from "../../../src/features/workspace/job-description-update-state";
import {
  discardJobDescriptionUpdateRecoveryRuntime,
  endJobDescriptionUpdateBeforeHandoff,
  recordJobDescriptionUpdateHandoff,
  recordJobDescriptionUpdateSettled,
  resetJobDescriptionUpdateRuntimeForContext,
  transitionJobDescriptionUpdateRuntime
} from "../../../src/features/workspace/job-description-update-controller";
const ATTEMPT: JobDescriptionUpdateAttempt = {
  apiOrigin: "https://api.example.test",
  actorRef: principalRef("principal:one"),
  projectRef: projectRef("project:alpha"),
  jobRef: requireJobRef("Test Job", "job:first"),
  description: requireJobDescription("Test description", "Updated description")
};
const TARGET: JobDescriptionUpdateTarget = {
  apiOrigin: ATTEMPT.apiOrigin,
  actorRef: ATTEMPT.actorRef,
  projectRef: ATTEMPT.projectRef,
  jobRef: ATTEMPT.jobRef
};

function initialHandoff() {
  const preparing = prepareJobDescriptionUpdate(ATTEMPT);
  const running = handOffJobDescriptionUpdate(preparing);
  const runtime = recordJobDescriptionUpdateHandoff(
    transitionJobDescriptionUpdateRuntime(
      { status: "idle" },
      preparing
    ),
    preparing,
    running
  );
  return { preparing, running, runtime };
}

describe("Job-description update workflow", () => {
  it("observes current descriptions without inventing an earlier outcome", () => {
    const retry = {
      status: "unconfirmed" as const,
      ...ATTEMPT,
      message: "Earlier outcome unknown."
    };
    expect(observeJobDescriptionUpdate(
      retry,
      TARGET,
      ATTEMPT.description
    )).toEqual({
      status: "observed",
      attemptedDescription: ATTEMPT.description,
      jobRef: ATTEMPT.jobRef,
      message:
        "The requested description is now current."
    });

    const otherDescription = requireJobDescription(
      "Other description",
      "Another current value"
    );
    expect(observeJobDescriptionUpdate(
      retry,
      TARGET,
      otherDescription
    )).toMatchObject({ status: "observed", message: expect.stringContaining("earlier request's outcome is still unknown") });
    expect(observeJobDescriptionUpdate({
      status: "saved",
      jobRef: ATTEMPT.jobRef,
      description: ATTEMPT.description
    }, TARGET, otherDescription)).toEqual({
      status: "observed",
      attemptedDescription: ATTEMPT.description,
      jobRef: ATTEMPT.jobRef,
      message:
        "The current description differs from the requested update."
    });
    expect(observeJobDescriptionUpdate(
      retry,
      { ...TARGET, projectRef: projectRef("project:other") },
      ATTEMPT.description
    )).toBe(retry);
  });

  it("does not manufacture uncertainty before request handoff", () => {
    const preparing = { status: "preparing" as const, ...ATTEMPT };
    expect(jobDescriptionUpdateLocksContext(preparing)).toBe(true);
    expect(jobDescriptionUpdateNeedsResolution(preparing)).toBe(false);
    expect(resetJobDescriptionUpdateForContextChange(
      preparing,
      "origin-change"
    )).toEqual({ status: "idle" });
  });

  it("correlates a pre-handoff failure with the exact attempted value", () => {
    const preparing = prepareJobDescriptionUpdate(ATTEMPT);
    const runtime = transitionJobDescriptionUpdateRuntime(
      { status: "idle" },
      preparing
    );
    const invalid = failJobDescriptionUpdateBeforeHandoff(
      preparing,
      "No request was sent."
    );
    if (invalid.status !== "invalid") {
      throw new Error("Expected an initial pre-handoff failure.");
    }
    expect(invalid.attemptedDescription).toBe(ATTEMPT.description);
    expect(endJobDescriptionUpdateBeforeHandoff(
      runtime,
      preparing,
      { ...invalid, attemptedDescription: "Another value" }
    )).toBe(runtime);
    expect(endJobDescriptionUpdateBeforeHandoff(
      runtime,
      preparing,
      invalid
    )).toBe(invalid);
  });

  it("cancels preparation without inventing a handed-off request", () => {
    const preparing = prepareJobDescriptionUpdate(ATTEMPT);
    expect(jobDescriptionUpdateHasTabLocalRecovery(preparing)).toBe(false);
    expect(cancelJobDescriptionUpdatePreparation(preparing)).toEqual({ status: "idle" });
  });

  it("turns an interrupted handed-off request into an owned uncertainty", () => {
    expect(resetJobDescriptionUpdateForContextChange(
      { status: "running", ...ATTEMPT },
      "origin-change"
    )).toEqual({
      status: "unconfirmed",
      ...ATTEMPT,
      message:
        "The API may have received the description update before the API origin changed. The description may already have changed."
    });
  });

  it("releases tracking without discarding the original attempt", () => {
    const unconfirmed = {
      status: "unconfirmed" as const,
      ...ATTEMPT,
      message: "Unknown outcome."
    };
    const stopped = stopTrackingJobDescriptionUpdate(unconfirmed);
    expect(stopped).toMatchObject({ status: "not-tracked", ...ATTEMPT });
    expect(jobDescriptionUpdateNeedsResolution(stopped)).toBe(false);
    expect(jobDescriptionUpdateHasTabLocalRecovery(stopped)).toBe(true);

    expect(resumeTrackingJobDescriptionUpdate(stopped, {
      apiOrigin: ATTEMPT.apiOrigin,
      actorRef: ATTEMPT.actorRef,
      projectRef: ATTEMPT.projectRef,
      jobRef: ATTEMPT.jobRef
    })).toMatchObject({ status: "unconfirmed", ...ATTEMPT });
    expect(discardJobDescriptionUpdateRecovery(stopped)).toEqual({
      status: "idle"
    });
  });

  it("refuses to resume under a different mutation authority", () => {
    const stopped = stopTrackingJobDescriptionUpdate({
      status: "unconfirmed",
      ...ATTEMPT,
      message: "Unknown outcome."
    });
    expect(resumeTrackingJobDescriptionUpdate(stopped, {
      apiOrigin: "https://other.example.test",
      actorRef: ATTEMPT.actorRef,
      projectRef: ATTEMPT.projectRef,
      jobRef: ATTEMPT.jobRef
    })).toBe(stopped);
    expect(resumeTrackingJobDescriptionUpdate(stopped, null)).toBe(stopped);
  });

  it("atomically rejects a stale recovery discard after tracking resumes", () => {
    const { running, runtime: handedOff } = initialHandoff();
    let runtime = handedOff;
    expect(() => transitionJobDescriptionUpdateRuntime(
      runtime,
      { status: "idle" }
    )).toThrow("An active Job-description handoff must settle or reset");
    const unconfirmed = recordUnconfirmedJobDescriptionUpdate(
      running,
      "Unknown outcome."
    );
    runtime = recordJobDescriptionUpdateSettled(
      runtime,
      running,
      unconfirmed
    );
    const stopped = stopTrackingJobDescriptionUpdate(unconfirmed);
    if (stopped.status !== "not-tracked") {
      throw new Error("Expected stopped description tracking.");
    }
    runtime = transitionJobDescriptionUpdateRuntime(runtime, stopped);
    const resetStopped = resetJobDescriptionUpdateRuntimeForContext(
      runtime,
      "origin-change"
    );
    expect(resetStopped).toBe(stopped);
    const resumed = resumeTrackingJobDescriptionUpdate(stopped, {
      apiOrigin: ATTEMPT.apiOrigin,
      actorRef: ATTEMPT.actorRef,
      projectRef: ATTEMPT.projectRef,
      jobRef: ATTEMPT.jobRef
    });
    if (resumed.status !== "unconfirmed") {
      throw new Error("Expected resumed description tracking.");
    }
    runtime = transitionJobDescriptionUpdateRuntime(runtime, resumed);

    const staleDiscard = discardJobDescriptionUpdateRecoveryRuntime(
      runtime,
      stopped
    );
    expect(staleDiscard).toBe(runtime);

    const currentStopped = stopTrackingJobDescriptionUpdate(resumed);
    runtime = transitionJobDescriptionUpdateRuntime(runtime, currentStopped);
    const discarded = discardJobDescriptionUpdateRecoveryRuntime(
      runtime,
      currentStopped
    );
    expect(discarded).toEqual({ status: "idle" });
  });

  it("settles definitive initial outcomes for the admitted run only", () => {
    const success = initialHandoff();
    const stale = initialHandoff();
    const saved = recordJobDescriptionUpdateSuccess(
      success.running,
      ATTEMPT.description
    );
    expect(recordJobDescriptionUpdateSettled(
      success.runtime,
      stale.running,
      saved
    )).toBe(success.runtime);
    const savedRuntime = recordJobDescriptionUpdateSettled(
      success.runtime,
      success.running,
      saved
    );
    expect(savedRuntime).toBe(saved);

    const rejection = initialHandoff();
    const invalid = recordJobDescriptionUpdateRejection(
      rejection.running,
      403,
      "Authorization denied"
    );
    if (invalid.status !== "invalid") {
      throw new Error("Expected an initial definitive rejection.");
    }
    expect(invalid.attemptedDescription).toBe(ATTEMPT.description);
    expect(recordJobDescriptionUpdateSettled(
      rejection.runtime,
      rejection.running,
      { ...invalid, attemptedDescription: "Another value" }
    )).toBe(rejection.runtime);
    const rejectedRuntime = recordJobDescriptionUpdateSettled(
      rejection.runtime,
      rejection.running,
      invalid
    );
    expect(rejectedRuntime).toBe(invalid);
  });
});
