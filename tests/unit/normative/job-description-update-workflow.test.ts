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
  resetJobDescriptionUpdateForContextChange,
  resumeTrackingJobDescriptionUpdate,
  stopTrackingJobDescriptionUpdate,
  type JobDescriptionUpdateAttempt
} from "../../../src/features/workspace/job-description-update-workflow";

const ATTEMPT: JobDescriptionUpdateAttempt = {
  apiOrigin: "https://api.example.test",
  actorRef: "principal:one",
  projectRef: requireProjectRef("Test project", "project:alpha"),
  jobRef: requireJobRef("Test Job", "job:first"),
  description: requireJobDescription("Test description", "Updated description")
};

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
});
