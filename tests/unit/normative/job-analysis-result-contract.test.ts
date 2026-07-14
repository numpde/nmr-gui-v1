import { describe, expect, it } from "vitest";

import {
  assertJobAnalysisResultListResponseContract,
  assertJobAnalysisResultReadResponseContract,
  buildJobAnalysisResultListPath,
  buildJobAnalysisResultReadPath,
  getJobAnalysisResultListOperation,
  getJobAnalysisResultReadOperation,
  JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID,
  JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA_ID
} from "../../../src/api/contract";

const RESULT_REF = `analysis_result:sha256:${"a".repeat(64)}`;

describe("Job AnalysisResult API contract helpers", () => {
  it("anchors both reviewed signed bodyless operations and response schemas", () => {
    expect(getJobAnalysisResultListOperation()).toEqual({
      method: "GET",
      pathTemplate: "/v1/jobs/{job_ref}/analysis-results"
    });
    expect(getJobAnalysisResultReadOperation()).toEqual({
      method: "GET",
      pathTemplate:
        "/v1/jobs/{job_ref}/analysis-results/{analysis_result_ref}"
    });
    expect(() => assertJobAnalysisResultListResponseContract()).not.toThrow();
    expect(() => assertJobAnalysisResultReadResponseContract()).not.toThrow();
    expect(JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID).toBe(
      "nmr.job.analysis_result.list.response.v1"
    );
    expect(JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA_ID).toBe(
      "nmr.job.analysis_result.read.response.v1"
    );
  });

  it("preserves literal colon-bearing refs in deterministic route paths", () => {
    expect(
      buildJobAnalysisResultListPath({
        jobRef: "job:one",
        limit: 25,
        cursor: "next_page-token"
      })
    ).toBe(
      "/v1/jobs/job:one/analysis-results?limit=25&cursor=next_page-token"
    );
    expect(
      buildJobAnalysisResultReadPath({
        jobRef: "job:one",
        analysisResultRef: RESULT_REF
      })
    ).toBe(`/v1/jobs/job:one/analysis-results/${RESULT_REF}`);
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
