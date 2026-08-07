import { describe, expect, it } from "vitest";

import {
  CANCELLED_JOB_STATE,
  classifyJobStateObservation,
  isJobState,
  jobStateCanBeCancelled,
  jobStateIsCancelled
} from "../../../src/api/job-state";

describe("Job state", () => {
  it("admits the current public Job states", () => {
    expect(isJobState("submitted")).toBe(true);
    expect(isJobState(CANCELLED_JOB_STATE)).toBe(true);
    expect(isJobState("finished")).toBe(false);
  });

  it("owns cancellation eligibility", () => {
    expect(jobStateCanBeCancelled("submitted")).toBe(true);
    expect(jobStateCanBeCancelled(CANCELLED_JOB_STATE)).toBe(false);
    expect(jobStateIsCancelled("submitted")).toBe(false);
    expect(jobStateIsCancelled(CANCELLED_JOB_STATE)).toBe(true);
  });

  it("treats cancellation as terminal against stale observations", () => {
    expect(classifyJobStateObservation(CANCELLED_JOB_STATE, "submitted"))
      .toBe("stale");
    expect(classifyJobStateObservation(CANCELLED_JOB_STATE, CANCELLED_JOB_STATE))
      .toBe("current");
    expect(classifyJobStateObservation("submitted", CANCELLED_JOB_STATE))
      .toBe("current");
    expect(classifyJobStateObservation("submitted", "submitted"))
      .toBe("current");
  });
});
