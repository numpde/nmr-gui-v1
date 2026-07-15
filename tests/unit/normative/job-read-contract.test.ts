import { describe, expect, it } from "vitest";

import {
  buildJobReadPath,
  getJobReadOperation,
  JOB_READ_RESPONSE_SCHEMA_ID,
  parseJobReadRequestUrl
} from "../../../src/api/contract";

describe("Job-read API contract", () => {
  it("exposes the reviewed exact-resource operation", () => {
    expect(getJobReadOperation()).toEqual({
      method: "GET",
      pathTemplate: "/v1/jobs/{job_ref}"
    });
    expect(JOB_READ_RESPONSE_SCHEMA_ID).toBe("nmr.job.read.response.v1");
  });

  it("builds and parses a literal Job-ref path", () => {
    const path = buildJobReadPath({ jobRef: "job:one" });
    expect(path).toBe("/v1/jobs/job:one");
    expect(
      parseJobReadRequestUrl(`https://api.example.test${path}`)
    ).toEqual({ jobRef: "job:one" });
  });

  it("preserves the contract's safe non-ResourceRef Job vocabulary", () => {
    expect(buildJobReadPath({ jobRef: "plain-ref" })).toBe(
      "/v1/jobs/plain-ref"
    );
    expect(
      parseJobReadRequestUrl("https://api.example.test/v1/jobs/plain-ref")
    ).toEqual({ jobRef: "plain-ref" });
  });

  it.each([
    "",
    "job/one",
    "job%3Aone",
    "job one",
    "job?one",
    "job#one"
  ])("rejects an unsafe Job ref: %s", (jobRef) => {
    expect(() => buildJobReadPath({ jobRef })).toThrow();
  });

  it.each([
    "/v2/jobs/job:one",
    "/v1/jobs/job:one/",
    "/v1/jobs/job%3Aone",
    "/v1/jobs/job:one?extra=true",
    "/v1/jobs/job:one#fragment"
  ])("rejects a non-contract request URL: %s", (path) => {
    expect(() =>
      parseJobReadRequestUrl(`https://api.example.test${path}`)
    ).toThrow();
  });
});
