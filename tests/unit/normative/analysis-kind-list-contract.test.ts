import { describe, expect, it } from "vitest";

import {
  ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID,
  buildAnalysisKindListPath,
  getAnalysisKindListOperation,
  parseAnalysisKindListRequestUrl
} from "../../../src/api/contract";
import type { AnalysisKindListCursorToken } from "../../../src/api/list-cursor-token";
import {
  requireResourceRef,
  type ResourceRef
} from "../../../src/api/resource-ref";
import { testAnalysisKindListCursor } from "../helpers/list-cursor-token";

describe("analysis-kind-list API contract helper", () => {
  const projectRef = requireResourceRef("test project", "project:alpha");
  it("selects the reviewed signed bodyless operation and closed response", () => {
    expect(getAnalysisKindListOperation()).toEqual({
      method: "GET",
      pathTemplate: "/v1/analysis-kinds",
      maxResponseBytes: 262_144
    });
    expect(ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID).toBe(
      "nmr.analysis_kind.list.response.v1"
    );
  });

  it("builds the required Project scope before optional pagination", () => {
    expect(
      buildAnalysisKindListPath({
        projectRef,
        limit: 25,
        cursor: testAnalysisKindListCursor("bmV4dA")
      })
    ).toBe(
      "/v1/analysis-kinds?project_ref=project%3Aalpha&limit=25&cursor=bmV4dA"
    );
    expect(parseAnalysisKindListRequestUrl(
      "https://api.example.test/v1/analysis-kinds?project_ref=project%3Aalpha&limit=25&cursor=bmV4dA"
    )).toEqual({
      projectRef: "project:alpha",
      limit: 25,
      cursor: "bmV4dA"
    });
  });

  it("rejects signed queries beyond the reviewed byte budget", () => {
    expect(() => parseAnalysisKindListRequestUrl(
      `https://api.example.test/v1/analysis-kinds?project_ref=project%3Aalpha&cursor=${"a".repeat(2052)}`
    )).toThrow("query exceeds the API contract query budget");
  });

  it.each(["", " project:alpha", "project:alpha ", "Project:alpha", "alpha"])(
    "rejects invalid project_ref %s",
    (invalidProjectRef) => {
      expect(() =>
        buildAnalysisKindListPath({
          projectRef: invalidProjectRef as ResourceRef
        })
      ).toThrow("Project reference is required for the analysis-kind-list query.");
    }
  );

  it.each([0, 101, 1.5, Number.NaN])("rejects invalid limit %s", (limit) => {
    expect(() =>
      buildAnalysisKindListPath({ projectRef, limit })
    ).toThrow("Analysis-kind-list limit must match the API contract bounds.");
  });

  it.each(["", "abc=", "abc+def", "abc/def", "abc def"])(
    "rejects invalid cursor %s",
    (cursor) => {
      expect(() =>
        buildAnalysisKindListPath({
          projectRef,
          cursor: cursor as AnalysisKindListCursorToken
        })
      ).toThrow(
        "Analysis-kind-list cursor must be an unpadded base64url token."
      );
    }
  );

  it("enforces the query byte budget", () => {
    expect(() =>
      buildAnalysisKindListPath({
        projectRef,
        cursor: testAnalysisKindListCursor("a".repeat(2052))
      })
    ).toThrow("Analysis-kind-list query exceeds the API contract query budget.");
  });
});
