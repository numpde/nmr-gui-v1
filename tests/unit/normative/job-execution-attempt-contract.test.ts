import { describe, expect, it } from "vitest";

import {
  buildJobExecutionAttemptListPath,
  JOB_EXECUTION_ATTEMPT_LIST_OPERATION,
  parseJobExecutionAttemptListRequestUrl
} from "../../../src/api/job-execution-attempt-list";
import { requireJobRef, type JobRef } from "../../../src/api/job-ref";
import type { ExecutionAttemptListCursorToken } from "../../../src/api/list-cursor-token";
import { testExecutionAttemptListCursor } from "../helpers/list-cursor-token";

const JOB_REF = requireJobRef("test Job reference", "job:one");

describe("Job ExecutionAttempt list API contract helpers", () => {
  it("exposes the validated signed list operation", () => {
    expect(JOB_EXECUTION_ATTEMPT_LIST_OPERATION).toMatchObject({
      method: "GET",
      pathTemplate: "/v1/jobs/{job_ref}/execution-attempts",
      requestBody: "none",
      maxResponseBytes: 1_048_576
    });
  });

  it("round-trips the literal Job scope and canonical pagination", () => {
    const path = buildJobExecutionAttemptListPath({
      jobRef: JOB_REF,
      limit: 25,
      cursor: testExecutionAttemptListCursor("bmV4dA")
    });
    expect(path).toBe(
      "/v1/jobs/job:one/execution-attempts?limit=25&cursor=bmV4dA"
    );
    expect(parseJobExecutionAttemptListRequestUrl(
      `https://api.example.test${path}`
    )).toEqual({
      jobRef: "job:one",
      limit: 25,
      cursor: "bmV4dA"
    });
  });

  it("derives the omitted limit default from the contract", () => {
    const path = buildJobExecutionAttemptListPath({ jobRef: JOB_REF });
    expect(parseJobExecutionAttemptListRequestUrl(
      `https://api.example.test${path}`
    )).toEqual({ jobRef: "job:one", limit: 50 });
  });

  it.each([
    "/v2/jobs/job:one/execution-attempts",
    "/v1/jobs/job:one/execution-attempts/",
    "/v1/jobs/job%3Aone/execution-attempts",
    "/v1/jobs/job:one/execution-attempts?limit=01",
    "/v1/jobs/job:one/execution-attempts?limit=101",
    "/v1/jobs/job:one/execution-attempts?cursor=bad%20cursor",
    "/v1/jobs/job:one/execution-attempts?limit=1&limit=2",
    "/v1/jobs/job:one/execution-attempts?unknown=true",
    "/v1/jobs/job:one/execution-attempts?cursor=bmV4dA&limit=25",
    "/v1/jobs/job:one/execution-attempts#fragment"
  ])("rejects a non-contract request URL: %s", (path) => {
    expect(() => parseJobExecutionAttemptListRequestUrl(
      `https://api.example.test${path}`
    )).toThrow();
  });

  it.each(["", "plain-ref", "job/one", "job%3Aone", "job one", "job?one"])(
    "rejects an unsafe Job reference: %s",
    (jobRef) => {
      expect(() => buildJobExecutionAttemptListPath({
        jobRef: jobRef as JobRef
      })).toThrow();
    }
  );

  it.each([0, 101, 1.5, Number.NaN])("rejects invalid limit %s", (limit) => {
    expect(() => buildJobExecutionAttemptListPath({
      jobRef: JOB_REF,
      limit
    })).toThrow(
      "Job-execution-attempt-list limit must match the API contract bounds."
    );
  });

  it.each(["", "abc=", "abc+def", "abc/def", "abc def"])(
    "rejects invalid cursor %s",
    (cursor) => {
      expect(() => buildJobExecutionAttemptListPath({
        jobRef: JOB_REF,
        cursor: cursor as ExecutionAttemptListCursorToken
      })).toThrow(
        "Job-execution-attempt-list cursor must be an unpadded base64url token."
      );
    }
  );

  it("enforces the contract query-byte budget", () => {
    expect(() => buildJobExecutionAttemptListPath({
      jobRef: JOB_REF,
      cursor: testExecutionAttemptListCursor("a".repeat(2052))
    })).toThrow(
      "Job-execution-attempt-list query exceeds the API contract query budget."
    );
  });
});
