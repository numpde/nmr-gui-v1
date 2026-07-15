import { describe, expect, it } from "vitest";

import {
  buildJobAnalysisResultListPath,
  buildJobAnalysisResultReadPath,
  getJobAnalysisResultListOperation,
  getJobAnalysisResultReadOperation,
  JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID,
  JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA_ID,
  parseJobAnalysisResultListRequestUrl,
  parseJobAnalysisResultReadRequestUrl
} from "../../../src/api/contract";
import { requireJobRef, type JobRef } from "../../../src/api/job-ref";
import {
  requireAnalysisResultRef,
  type AnalysisResultRef
} from "../../../src/api/analysis-result-ref";
import type { AnalysisResultListCursorToken } from "../../../src/api/list-cursor-token";
import { testAnalysisResultListCursor } from "../helpers/list-cursor-token";

const RESULT_REF = requireAnalysisResultRef(
  "test AnalysisResult reference",
  `analysis_result:sha256:${"a".repeat(64)}`
);
const JOB_REF = requireJobRef("test Job reference", "job:one");

describe("Job AnalysisResult API contract helpers", () => {
  it("exposes the validated execution operations", () => {
    expect(getJobAnalysisResultListOperation()).toEqual({
      method: "GET",
      pathTemplate: "/v1/jobs/{job_ref}/analysis-results",
      maxResponseBytes: 2_097_152
    });
    expect(getJobAnalysisResultReadOperation()).toEqual({
      method: "GET",
      pathTemplate:
        "/v1/jobs/{job_ref}/analysis-results/{analysis_result_ref}",
      maxResponseBytes: 2_097_152
    });
  });

  it("anchors both reviewed response schemas", () => {
    expect(JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID).toBe(
      "nmr.job.analysis_result.list.response.v1"
    );
    expect(JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA_ID).toBe(
      "nmr.job.analysis_result.read.response.v1"
    );
  });

  it("preserves literal colon-bearing refs in deterministic route paths", () => {
    const listPath = buildJobAnalysisResultListPath({
      jobRef: JOB_REF,
      limit: 25,
      cursor: testAnalysisResultListCursor("bmV4dA")
    });
    expect(listPath).toBe(
      "/v1/jobs/job:one/analysis-results?limit=25&cursor=bmV4dA"
    );
    expect(parseJobAnalysisResultListRequestUrl(
      `https://api.example.test${listPath}`
    )).toEqual({
      jobRef: "job:one",
      limit: 25,
      cursor: "bmV4dA"
    });
    const readPath = buildJobAnalysisResultReadPath({
      jobRef: JOB_REF,
      analysisResultRef: RESULT_REF
    });
    expect(readPath).toBe(`/v1/jobs/job:one/analysis-results/${RESULT_REF}`);
    expect(parseJobAnalysisResultReadRequestUrl(
      `https://api.example.test${readPath}`
    )).toEqual({ jobRef: "job:one", analysisResultRef: RESULT_REF });
  });

  it("normalizes an omitted result-list limit from the contract", () => {
    const path = buildJobAnalysisResultListPath({ jobRef: JOB_REF });
    expect(parseJobAnalysisResultListRequestUrl(
      `https://api.example.test${path}`
    )).toEqual({ jobRef: "job:one", limit: 50 });
  });

  it.each([
    "/v2/jobs/job:one/analysis-results",
    "/v1/jobs/job:one/analysis-results/",
    "/v1/jobs/job%3Aone/analysis-results",
    "/v1/jobs/job:one/analysis-results?limit=01",
    "/v1/jobs/job:one/analysis-results?limit=101",
    "/v1/jobs/job:one/analysis-results?cursor=bad%20cursor",
    "/v1/jobs/job:one/analysis-results?limit=1&limit=2",
    "/v1/jobs/job:one/analysis-results?unknown=true",
    "/v1/jobs/job:one/analysis-results#fragment"
  ])("rejects a non-contract result-list request URL: %s", (path) => {
    expect(() => parseJobAnalysisResultListRequestUrl(
      `https://api.example.test${path}`
    )).toThrow();
  });

  it.each([
    `/v2/jobs/job:one/analysis-results/${RESULT_REF}`,
    `/v1/jobs/job:one/analysis-results/${RESULT_REF}/`,
    `/v1/jobs/job%3Aone/analysis-results/${RESULT_REF}`,
    `/v1/jobs/job:one/analysis-results/${encodeURIComponent(RESULT_REF)}`,
    "/v1/jobs/job:one/analysis-results/analysis_result:invalid",
    `/v1/jobs/job:one/analysis-results/${RESULT_REF}?extra=true`,
    `/v1/jobs/job:one/analysis-results/${RESULT_REF}#fragment`
  ])("rejects a non-contract result-read request URL: %s", (path) => {
    expect(() => parseJobAnalysisResultReadRequestUrl(
      `https://api.example.test${path}`
    )).toThrow();
  });

  it.each(["", "plain-ref", "job/one", "job%3Aone", "job one", "job?one", "job#one"])(
    "rejects an unsafe list job ref: %s",
    (jobRef) => {
      expect(() => buildJobAnalysisResultListPath({ jobRef: jobRef as JobRef })).toThrow();
    }
  );

  it.each(["", "plain-ref", "job/one", "job%3Aone", "job one", "job?one", "job#one"])(
    "rejects an unsafe read job ref: %s",
    (jobRef) => {
      expect(() =>
        buildJobAnalysisResultReadPath({ jobRef: jobRef as JobRef, analysisResultRef: RESULT_REF })
      ).toThrow();
    }
  );

  it.each([0, 101, 1.5, Number.NaN])("rejects invalid list limit %s", (limit) => {
    expect(() =>
      buildJobAnalysisResultListPath({ jobRef: JOB_REF, limit })
    ).toThrow(
      "Job-analysis-result-list limit must match the API contract bounds."
    );
  });

  it.each(["", "abc=", "abc+def", "abc/def", "abc def"])(
    "rejects invalid list cursor %s",
    (cursor) => {
      expect(() =>
        buildJobAnalysisResultListPath({
          jobRef: JOB_REF,
          cursor: cursor as AnalysisResultListCursorToken
        })
      ).toThrow(
        "Job-analysis-result-list cursor must be an unpadded base64url token."
      );
    }
  );

  it("rejects an invalid AnalysisResult ref and an oversized query", () => {
    expect(() =>
      buildJobAnalysisResultReadPath({
        jobRef: JOB_REF,
        analysisResultRef: "analysis_result:one" as AnalysisResultRef
      })
    ).toThrow(
      "Analysis-result reference is required for the job-analysis-result-read path."
    );
    expect(() =>
      buildJobAnalysisResultListPath({
        jobRef: JOB_REF,
        cursor: testAnalysisResultListCursor("a".repeat(2052))
      })
    ).toThrow(
      "Job-analysis-result-list query exceeds the API contract query budget."
    );
  });
});
