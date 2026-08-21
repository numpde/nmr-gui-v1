import { describe, expect, it } from "vitest";

import {
  CANCELLED_JOB_STATE,
  classifyJobStateObservation,
  isJobState,
  jobStateCanBeCancelled,
  jobStateIsCancelled,
  nextJobAdmissionState
} from "../../../src/api/job-state";

describe("Job state", () => {
  it("admits the current public Job states", () => {
    expect(isJobState("open")).toBe(true);
    expect(isJobState("closed")).toBe(true);
    expect(isJobState(CANCELLED_JOB_STATE)).toBe(true);
    expect(isJobState("finished")).toBe(false);
  });

  it("owns cancellation eligibility", () => {
    expect(jobStateCanBeCancelled("open")).toBe(true);
    expect(jobStateCanBeCancelled("closed")).toBe(true);
    expect(jobStateCanBeCancelled(CANCELLED_JOB_STATE)).toBe(false);
    expect(jobStateIsCancelled("open")).toBe(false);
    expect(jobStateIsCancelled("closed")).toBe(false);
    expect(jobStateIsCancelled(CANCELLED_JOB_STATE)).toBe(true);
  });

  it("owns the reversible admission-state target", () => {
    expect(nextJobAdmissionState("open")).toBe("closed");
    expect(nextJobAdmissionState("closed")).toBe("open");
    expect(nextJobAdmissionState(CANCELLED_JOB_STATE)).toBeUndefined();
  });

  it("treats cancellation as terminal against stale observations", () => {
    expect(classifyJobStateObservation(CANCELLED_JOB_STATE, "open"))
      .toBe("stale");
    expect(classifyJobStateObservation(CANCELLED_JOB_STATE, "closed"))
      .toBe("stale");
    expect(classifyJobStateObservation(CANCELLED_JOB_STATE, CANCELLED_JOB_STATE))
      .toBe("current");
    expect(classifyJobStateObservation("open", CANCELLED_JOB_STATE))
      .toBe("current");
    expect(classifyJobStateObservation("open", "closed"))
      .toBe("current");
    expect(classifyJobStateObservation("closed", "open"))
      .toBe("current");
    expect(classifyJobStateObservation("open", "open"))
      .toBe("current");
  });
});
