import { describe, expect, it } from "vitest";

import {
  assertJobListResponseContract,
  buildJobListPath,
  getJobListOperation,
  JOB_LIST_RESPONSE_SCHEMA_ID,
} from "../../../src/api/contract";

describe("job-list API contract helper", () => {
  it("selects the contract-owned signed bodyless Job-list operation", () => {
    expect(getJobListOperation()).toEqual({
      method: "GET",
      pathTemplate: "/v1/jobs"
    });
  });

  it("anchors the reviewed 200 JobListResponseV1 closed envelope", () => {
    expect(() => assertJobListResponseContract()).not.toThrow();
    expect(JOB_LIST_RESPONSE_SCHEMA_ID).toBe("nmr.job.list.response.v1");
  });

  it("anchors the reviewed JobSnapshotV1 closed item shape", () => {
    expect(() => assertJobListResponseContract()).not.toThrow();
  });

  it("builds an origin-relative job-list path with strict query encoding", () => {
    expect(
      buildJobListPath({
        projectRef: "project:alpha beta+gamma",
        limit: 25,
        cursor: "next_page-token"
      })
    ).toBe(
      "/v1/jobs?project_ref=project%3Aalpha%20beta%2Bgamma&limit=25&cursor=next_page-token"
    );
  });

  it("omits optional query parameters when they are undefined", () => {
    expect(buildJobListPath({ projectRef: "project:alpha" })).toBe(
      "/v1/jobs?project_ref=project%3Aalpha"
    );
  });

  it.each(["", " ", " project:alpha", "project:alpha "])(
    "rejects blank or surrounding-whitespace project_ref: %s",
    (projectRef) => {
      expect(() => buildJobListPath({ projectRef })).toThrow(
        "Project reference is required for the job-list query."
      );
    }
  );

  it.each([0, 101, 1.5, Number.NaN])(
    "rejects invalid job-list limit: %s",
    (limit) => {
      expect(() => buildJobListPath({ projectRef: "project:alpha", limit })).toThrow(
        "Job-list limit must match the API contract bounds."
      );
    }
  );

  it.each(["", "abc=", "abc+def", "abc/def", "abc def"])(
    "rejects an invalid cursor token when cursor is provided: %s",
    (cursor) => {
      expect(() =>
        buildJobListPath({ projectRef: "project:alpha", cursor })
      ).toThrow("Job-list cursor must be an unpadded base64url token.");
    }
  );

  it("rejects a query that exceeds the contract query byte budget", () => {
    expect(() =>
      buildJobListPath({ projectRef: "a".repeat(2037) })
    ).toThrow("Job-list query exceeds the API contract query budget.");
  });
});
