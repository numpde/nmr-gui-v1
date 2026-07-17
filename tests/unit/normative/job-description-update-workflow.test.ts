import { describe, expect, it } from "vitest";

import { requireJobDescription } from "../../../src/api/job-description";
import { requireJobRef } from "../../../src/api/job-ref";
import { requireProjectRef } from "../../../src/api/project-ref";
import {
  cancelJobDescriptionUpdatePreparation,
  discardJobDescriptionUpdateRecovery,
  jobDescriptionUpdateLocksContext,
  jobDescriptionUpdateNeedsResolution,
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
