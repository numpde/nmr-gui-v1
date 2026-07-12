import { describe, expect, it } from "vitest";

import {
  ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID,
  assertAnalysisKindListResponseContract,
  buildAnalysisKindListPath,
  getAnalysisKindListOperation
} from "../../../src/api/contract";

describe("analysis-kind-list API contract helper", () => {
  it("selects the reviewed signed bodyless operation and closed response", () => {
    expect(getAnalysisKindListOperation()).toEqual({
      method: "GET",
      pathTemplate: "/v1/analysis-kinds"
    });
    expect(() => assertAnalysisKindListResponseContract()).not.toThrow();
    expect(ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID).toBe(
      "nmr.analysis_kind.list.response.v1"
    );
  });

  it("builds the required Project scope before optional pagination", () => {
    expect(
      buildAnalysisKindListPath({
        projectRef: "project:alpha",
        limit: 25,
        cursor: "next_page-token"
      })
    ).toBe(
      "/v1/analysis-kinds?project_ref=project%3Aalpha&limit=25&cursor=next_page-token"
    );
  });

  it.each(["", " project:alpha", "project:alpha ", "Project:alpha", "alpha"])(
    "rejects invalid project_ref %s",
    (projectRef) => {
      expect(() => buildAnalysisKindListPath({ projectRef })).toThrow(
        "Project reference is required for the analysis-kind-list query."
      );
    }
  );

  it.each([0, 101, 1.5, Number.NaN])("rejects invalid limit %s", (limit) => {
    expect(() =>
      buildAnalysisKindListPath({ projectRef: "project:alpha", limit })
    ).toThrow("Analysis-kind-list limit must match the API contract bounds.");
  });

  it.each(["", "abc=", "abc+def", "abc/def", "abc def"])(
    "rejects invalid cursor %s",
    (cursor) => {
      expect(() =>
        buildAnalysisKindListPath({ projectRef: "project:alpha", cursor })
      ).toThrow(
        "Analysis-kind-list cursor must be an unpadded base64url token."
      );
    }
  );

  it("enforces the query byte budget", () => {
    expect(() =>
      buildAnalysisKindListPath({
        projectRef: "project:alpha",
        cursor: "a".repeat(2049)
      })
    ).toThrow("Analysis-kind-list query exceeds the API contract query budget.");
  });
});
