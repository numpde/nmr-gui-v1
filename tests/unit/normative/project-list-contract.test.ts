import { describe, expect, it } from "vitest";

import {
  buildProjectListPath,
  PROJECT_LIST_OPERATION,
  parseProjectListRequestUrl
} from "../../../src/api/project-list";
import type { ProjectListCursorToken } from "../../../src/api/list-cursor-token";
import { testProjectListCursor } from "../helpers/list-cursor-token";

describe("project-list API contract helper", () => {
  it("selects the reviewed signed bodyless operation and closed response", () => {
    expect(PROJECT_LIST_OPERATION).toMatchObject({
      method: "GET",
      pathTemplate: "/v1/projects",
      maxResponseBytes: 1_048_576
    });
  });

  it("builds the optional pagination query deterministically", () => {
    expect(buildProjectListPath()).toBe("/v1/projects");
    expect(buildProjectListPath({
      limit: 25,
      cursor: testProjectListCursor("bmV4dA")
    })).toBe(
      "/v1/projects?limit=25&cursor=bmV4dA"
    );
    expect(parseProjectListRequestUrl(
      "https://api.example.test/v1/projects?limit=25&cursor=bmV4dA"
    )).toEqual({ limit: 25, cursor: "bmV4dA" });
  });

  it("rejects signed queries beyond the reviewed byte budget", () => {
    expect(() => parseProjectListRequestUrl(
      `https://api.example.test/v1/projects?cursor=${"a".repeat(2052)}`
    )).toThrow("query exceeds the API contract query budget");
  });

  it.each([0, 26, 1.5, Number.NaN])("rejects invalid limit %s", (limit) => {
    expect(() => buildProjectListPath({ limit })).toThrow(
      "Project-list limit must match the API contract bounds."
    );
  });

  it.each(["", "abc=", "abc+def", "abc/def", "abc def"])(
    "rejects invalid cursor %s",
    (cursor) => {
      expect(() => buildProjectListPath({
        cursor: cursor as ProjectListCursorToken
      })).toThrow(
        "Project-list cursor must be an unpadded base64url token."
      );
    }
  );

  it("enforces the query byte budget", () => {
    expect(() => buildProjectListPath({
      cursor: testProjectListCursor("a".repeat(2052))
    })).toThrow(
      "Project-list query exceeds the API contract query budget."
    );
  });
});
