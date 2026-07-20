import { describe, expect, it } from "vitest";

import {
  buildJobListPath,
  getJobListOperation,
  parseJobListRequestUrl,
} from "../../../src/api/contract";
import type { JobListCursorToken } from "../../../src/api/list-cursor-token";
import { requireProjectRef, type ProjectRef } from "../../../src/api/project-ref";
import { testJobListCursor } from "../helpers/list-cursor-token";

const projectRef = (value: string) => requireProjectRef("Test project", value);

describe("job-list API contract helper", () => {
  it("selects the contract-owned signed bodyless Job-list operation", () => {
    expect(getJobListOperation()).toMatchObject({
      method: "GET",
      pathTemplate: "/v1/jobs",
      maxResponseBytes: 262_144
    });
  });

  it("builds an origin-relative job-list path with canonical query encoding", () => {
    expect(
      buildJobListPath({
        projectRef: projectRef("project:alpha"),
        limit: 25,
        cursor: testJobListCursor("bmV4dA")
      })
    ).toBe(
      "/v1/jobs?project_ref=project%3Aalpha&limit=25&cursor=bmV4dA"
    );
  });

  it("omits optional query parameters when they are undefined", () => {
    const path = buildJobListPath({ projectRef: projectRef("project:alpha") });
    expect(path).toBe(
      "/v1/jobs?project_ref=project%3Aalpha"
    );
    expect(parseJobListRequestUrl(`https://api.example.test${path}`)).toEqual({
      projectRef: "project:alpha",
      limit: 50
    });
  });

  it("rejects signed queries beyond the reviewed byte budget", () => {
    expect(() => parseJobListRequestUrl(
      `https://api.example.test/v1/jobs?project_ref=${"a".repeat(2052)}`
    )).toThrow("query exceeds the API contract query budget");
  });

  it("rejects a nonempty project_ref outside the ProjectRef contract", () => {
    expect(() => parseJobListRequestUrl(
      "https://api.example.test/v1/jobs?project_ref=not-a-project"
    )).toThrow("one valid project_ref");
  });

  it.each([
    "project_ref=project%3aalpha",
    "project%5Fref=project%3Aalpha",
    "limit=%32%35&project_ref=project%3Aalpha",
    "limit=25&project_ref=project%3Aalpha"
  ])("rejects a noncanonical signed query: %s", (query) => {
    expect(() => parseJobListRequestUrl(
      `https://api.example.test/v1/jobs?${query}`
    )).toThrow("canonical query encoding and order");
  });

  it.each(["", " ", " project:alpha", "project:alpha "])(
    "rejects blank or surrounding-whitespace project_ref: %s",
    (projectRef) => {
      expect(() => buildJobListPath({ projectRef: projectRef as ProjectRef })).toThrow(
        "Project reference is required for the job-list query."
      );
    }
  );

  it.each([0, 101, 1.5, Number.NaN])(
    "rejects invalid job-list limit: %s",
    (limit) => {
      expect(() => buildJobListPath({ projectRef: projectRef("project:alpha"), limit })).toThrow(
        "Job-list limit must match the API contract bounds."
      );
    }
  );

  it.each(["", "abc=", "abc+def", "abc/def", "abc def"])(
    "rejects an invalid cursor token when cursor is provided: %s",
    (cursor) => {
      expect(() =>
        buildJobListPath({
          projectRef: projectRef("project:alpha"),
          cursor: cursor as JobListCursorToken
        })
      ).toThrow("Job-list cursor must be an unpadded base64url token.");
    }
  );
});
