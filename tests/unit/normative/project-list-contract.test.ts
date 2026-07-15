import { describe, expect, it } from "vitest";

import {
  buildProjectListPath,
  getProjectListOperation,
  parseProjectListRequestUrl,
  PROJECT_LIST_RESPONSE_SCHEMA_ID
} from "../../../src/api/contract";

describe("project-list API contract helper", () => {
  it("selects the reviewed signed bodyless operation and closed response", () => {
    expect(getProjectListOperation()).toEqual({
      method: "GET",
      pathTemplate: "/v1/projects"
    });
    expect(PROJECT_LIST_RESPONSE_SCHEMA_ID).toBe("nmr.project.list.response.v1");
  });

  it("builds the optional pagination query deterministically", () => {
    expect(buildProjectListPath()).toBe("/v1/projects");
    expect(buildProjectListPath({ limit: 25, cursor: "next_page-token" })).toBe(
      "/v1/projects?limit=25&cursor=next_page-token"
    );
    expect(parseProjectListRequestUrl(
      "https://api.example.test/v1/projects?limit=25&cursor=next_page-token"
    )).toEqual({ limit: 25, cursor: "next_page-token" });
  });

  it("rejects signed queries beyond the reviewed byte budget", () => {
    expect(() => parseProjectListRequestUrl(
      `https://api.example.test/v1/projects?cursor=${"a".repeat(2049)}`
    )).toThrow("query exceeds the API contract query budget");
  });

  it.each([0, 101, 1.5, Number.NaN])("rejects invalid limit %s", (limit) => {
    expect(() => buildProjectListPath({ limit })).toThrow(
      "Project-list limit must match the API contract bounds."
    );
  });

  it.each(["", "abc=", "abc+def", "abc/def", "abc def"])(
    "rejects invalid cursor %s",
    (cursor) => {
      expect(() => buildProjectListPath({ cursor })).toThrow(
        "Project-list cursor must be an unpadded base64url token."
      );
    }
  );

  it("enforces the query byte budget", () => {
    expect(() => buildProjectListPath({ cursor: "a".repeat(2049) })).toThrow(
      "Project-list query exceeds the API contract query budget."
    );
  });
});
