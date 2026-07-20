import { describe, expect, it } from "vitest";

import { requireJobDescription } from "../../../src/api/job-description";
import { requireJobRef } from "../../../src/api/job-ref";
import { requireProjectRef } from "../../../src/api/project-ref";
import {
  cancelJobDescriptionUpdatePreparation,
  discardJobDescriptionUpdateRecovery,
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
  stopTrackingJobDescriptionUpdate,
  type JobDescriptionUpdateAttempt
} from "../../../src/features/workspace/job-description-update-workflow";
import {
  createJobDescriptionUpdateRuntime,
  discardJobDescriptionUpdateRecoveryRuntime,
  recordJobDescriptionUpdateHandoff,
  recordJobDescriptionUpdateSettled,
  resetJobDescriptionUpdateRuntimeForContext,
  transitionJobDescriptionUpdateRuntime
} from "../../../src/features/workspace/job-description-update-runtime";

const ATTEMPT: JobDescriptionUpdateAttempt = {
  apiOrigin: "https://api.example.test",
  actorRef: "principal:one",
  projectRef: requireProjectRef("Test project", "project:alpha"),
  jobRef: requireJobRef("Test Job", "job:first"),
  description: requireJobDescription("Test description", "Updated description")
};

function initialHandoff<Snapshot>(snapshot: Snapshot, mutationRunId = 1) {
  const preparing = prepareJobDescriptionUpdate(ATTEMPT, null);
  const running = handOffJobDescriptionUpdate(preparing);
  const runtime = recordJobDescriptionUpdateHandoff(
    transitionJobDescriptionUpdateRuntime(
      createJobDescriptionUpdateRuntime<Snapshot>(),
      preparing
    ),
    preparing,
    running,
    snapshot,
    mutationRunId
  );
  return { preparing, running, runtime };
}

describe("Job-description update workflow", () => {
  it("owns retry rejection and observation resolution", () => {
    const retry = {
      status: "unconfirmed" as const,
      ...ATTEMPT,
      message: "Earlier outcome unknown."
    };
    const preparing = prepareJobDescriptionUpdate(ATTEMPT, retry);
    expect(() => prepareJobDescriptionUpdate({
      ...ATTEMPT,
      jobRef: requireJobRef("Other Job", "job:second")
    }, retry)).toThrow(
      "Job-description retry preparation must preserve the exact attempt."
    );
    const running = handOffJobDescriptionUpdate(preparing);
    expect(recordJobDescriptionUpdateRejection(
      running,
      403,
      "Authorization denied"
    )).toEqual({
      ...retry,
      message:
        "The retry was rejected (403): Authorization denied. The earlier description outcome remains unconfirmed."
    });
    expect(observeJobDescriptionUpdate(
      retry,
      ATTEMPT.jobRef,
      ATTEMPT.description
    )).toEqual({
      status: "observed",
      jobRef: ATTEMPT.jobRef,
      message:
        "Refresh observed the requested description as the current value."
    });

    const otherDescription = requireJobDescription(
      "Other description",
      "Another current value"
    );
    expect(observeJobDescriptionUpdate(
      retry,
      ATTEMPT.jobRef,
      otherDescription
    )).toBe(retry);
    expect(observeJobDescriptionUpdate({
      status: "saved",
      jobRef: ATTEMPT.jobRef,
      description: ATTEMPT.description
    }, ATTEMPT.jobRef, otherDescription)).toEqual({
      status: "observed",
      jobRef: ATTEMPT.jobRef,
      message:
        "Refresh verified a different current description. You can edit that value now."
    });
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

  it("restores an earlier uncertainty when retry preparation is cancelled", () => {
    expect(cancelJobDescriptionUpdatePreparation({
      status: "preparing",
      ...ATTEMPT,
      retryAnchorMessage: "Earlier outcome unknown."
    })).toEqual({
      status: "unconfirmed",
      ...ATTEMPT,
      message: "Earlier outcome unknown."
    });
  });

  it("turns an interrupted handed-off request into an owned uncertainty", () => {
    expect(resetJobDescriptionUpdateForContextChange(
      { status: "running", ...ATTEMPT },
      "origin-change"
    )).toEqual({
      status: "unconfirmed",
      ...ATTEMPT,
      message:
        "The API origin changed after this description request was handed off. Its outcome remains unconfirmed."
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
  });

  it("atomically rejects a stale recovery discard after tracking resumes", () => {
    const { running, runtime: handedOff } = initialHandoff("pending request");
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
      unconfirmed,
      "failed request",
      1
    );
    const unresolvedEvidence = runtime.evidence;
    const retryPreparing = prepareJobDescriptionUpdate(ATTEMPT, unconfirmed);
    const resetRetry = resetJobDescriptionUpdateRuntimeForContext(
      transitionJobDescriptionUpdateRuntime(runtime, retryPreparing),
      "credential-change"
    );
    expect(resetRetry.workflow).toMatchObject({
      status: "unconfirmed",
      ...ATTEMPT
    });
    expect(resetRetry.evidence).toBe(unresolvedEvidence);
    const stopped = stopTrackingJobDescriptionUpdate(unconfirmed);
    if (stopped.status !== "not-tracked") {
      throw new Error("Expected stopped description tracking.");
    }
    runtime = transitionJobDescriptionUpdateRuntime(runtime, stopped);
    const resetStopped = resetJobDescriptionUpdateRuntimeForContext(
      runtime,
      "origin-change"
    );
    expect(resetStopped.workflow).toBe(stopped);
    expect(resetStopped.evidence).toBe(unresolvedEvidence);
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
    expect(staleDiscard.evidence?.unresolved?.snapshot).toBe("failed request");

    const currentStopped = stopTrackingJobDescriptionUpdate(resumed);
    runtime = transitionJobDescriptionUpdateRuntime(runtime, currentStopped);
    const discarded = discardJobDescriptionUpdateRecoveryRuntime(
      runtime,
      currentStopped
    );
    expect(discarded.workflow).toEqual({ status: "idle" });
    expect(discarded.evidence?.unresolved).toBeUndefined();
    expect(discarded.evidence?.latest.snapshot).toBe("failed request");
  });

  it("resolves evidence for definitive initial outcomes", () => {
    const success = initialHandoff("pending success", 10);
    const saved = recordJobDescriptionUpdateSuccess(
      success.running,
      ATTEMPT.description
    );
    const savedRuntime = recordJobDescriptionUpdateSettled(
      success.runtime,
      success.running,
      saved,
      "saved response",
      10
    );
    expect(savedRuntime.workflow).toBe(saved);
    expect(savedRuntime.evidence?.latest.snapshot).toBe("saved response");
    expect(savedRuntime.evidence?.unresolved).toBeUndefined();

    const rejection = initialHandoff("pending rejection", 20);
    const invalid = recordJobDescriptionUpdateRejection(
      rejection.running,
      403,
      "Authorization denied"
    );
    const rejectedRuntime = recordJobDescriptionUpdateSettled(
      rejection.runtime,
      rejection.running,
      invalid,
      "rejected response",
      20
    );
    expect(rejectedRuntime.workflow).toBe(invalid);
    expect(rejectedRuntime.evidence?.latest.snapshot).toBe("rejected response");
    expect(rejectedRuntime.evidence?.unresolved).toBeUndefined();
  });
});
