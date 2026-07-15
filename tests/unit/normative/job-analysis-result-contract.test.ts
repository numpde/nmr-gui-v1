import { describe, expect, it } from "vitest";

import {
  buildJobAnalysisResultListPath,
  buildJobAnalysisResultReadPath,
  getJobAnalysisResultListOperation,
  getJobAnalysisResultReadMaxResponseBytes,
  getJobAnalysisResultReadOperation,
  JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID,
  JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA_ID,
  parseJobAnalysisResultListRequestUrl,
  parseJobAnalysisResultReadRequestUrl
} from "../../../src/api/contract";

const RESULT_REF = `analysis_result:sha256:${"a".repeat(64)}`;

describe("Job AnalysisResult API contract helpers", () => {
  it("exposes the validated execution operations", () => {
    expect(getJobAnalysisResultListOperation()).toEqual({
      method: "GET",
      pathTemplate: "/v1/jobs/{job_ref}/analysis-results"
    });
    expect(getJobAnalysisResultReadOperation()).toEqual({
      method: "GET",
      pathTemplate:
        "/v1/jobs/{job_ref}/analysis-results/{analysis_result_ref}"
    });
  });

  it("anchors both reviewed response schemas", () => {
    expect(JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID).toBe(
      "nmr.job.analysis_result.list.response.v1"
    );
    expect(JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA_ID).toBe(
      "nmr.job.analysis_result.read.response.v1"
    );
    expect(getJobAnalysisResultReadMaxResponseBytes()).toBe(1_179_648);
  });

  it("preserves literal colon-bearing refs in deterministic route paths", () => {
    const listPath = buildJobAnalysisResultListPath({
      jobRef: "job:one",
      limit: 25,
      cursor: "next_page-token"
    });
    expect(listPath).toBe(
      "/v1/jobs/job:one/analysis-results?limit=25&cursor=next_page-token"
    );
    expect(parseJobAnalysisResultListRequestUrl(
      `https://api.example.test${listPath}`
    )).toEqual({
      jobRef: "job:one",
      limit: 25,
      cursor: "next_page-token"
    });
    const readPath = buildJobAnalysisResultReadPath({
      jobRef: "job:one",
      analysisResultRef: RESULT_REF
    });
    expect(readPath).toBe(`/v1/jobs/job:one/analysis-results/${RESULT_REF}`);
    expect(parseJobAnalysisResultReadRequestUrl(
      `https://api.example.test${readPath}`
    )).toEqual({ jobRef: "job:one", analysisResultRef: RESULT_REF });
  });

  it("normalizes an omitted result-list limit from the contract", () => {
    const path = buildJobAnalysisResultListPath({ jobRef: "job:one" });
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
      expect(() => buildJobAnalysisResultListPath({ jobRef })).toThrow();
    }
  );

  it.each(["", "plain-ref", "job/one", "job%3Aone", "job one", "job?one", "job#one"])(
    "rejects an unsafe read job ref: %s",
    (jobRef) => {
      expect(() =>
        buildJobAnalysisResultReadPath({ jobRef, analysisResultRef: RESULT_REF })
      ).toThrow();
    }
  );

  it.each([0, 101, 1.5, Number.NaN])("rejects invalid list limit %s", (limit) => {
    expect(() =>
      buildJobAnalysisResultListPath({ jobRef: "job:one", limit })
    ).toThrow(
      "Job-analysis-result-list limit must match the API contract bounds."
    );
  });

  it.each(["", "abc=", "abc+def", "abc/def", "abc def"])(
    "rejects invalid list cursor %s",
    (cursor) => {
      expect(() =>
        buildJobAnalysisResultListPath({ jobRef: "job:one", cursor })
      ).toThrow(
        "Job-analysis-result-list cursor must be an unpadded base64url token."
      );
    }
  );

  it("rejects an invalid AnalysisResult ref and an oversized query", () => {
    expect(() =>
      buildJobAnalysisResultReadPath({
        jobRef: "job:one",
        analysisResultRef: "analysis_result:one"
      })
    ).toThrow(
      "Analysis-result reference is required for the job-analysis-result-read path."
    );
    expect(() =>
      buildJobAnalysisResultListPath({
        jobRef: "job:one",
        cursor: "a".repeat(2049)
      })
    ).toThrow(
      "Job-analysis-result-list query exceeds the API contract query budget."
    );
  });
});
