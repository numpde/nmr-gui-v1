import { describe, expect, it } from "vitest";

import type { JobListSuccess } from "../../../src/api/job-list";
import { requireResourceRef } from "../../../src/api/resource-ref";
import {
  isCurrentJobList,
  jobListPageTarget,
  jobListRequestScope,
  retainedJobPage,
  runningJobList,
  type JobListState
} from "../../../src/features/workspace/job-list-state";
import type { ProjectRequestScope } from "../../../src/features/workspace/project-request-scope";
import { testJobListCursor } from "../helpers/list-cursor-token";

const API_ORIGIN = "https://api.example.test";
const PROJECT_REF = requireResourceRef("test Project reference", "project:alpha");
const CURSOR = testJobListCursor("page_two");
const SCOPE = {
  apiOrigin: API_ORIGIN,
  credentialRevision: 3,
  principalRef: "principal:owner",
  projectRef: PROJECT_REF
} satisfies ProjectRequestScope;

function response(): JobListSuccess {
  return {
    schemaId: "nmr.job.list.response.v1",
    projectRef: "project:alpha",
    jobs: [],
    nextCursor: CURSOR
  };
}

describe("Job-list state authority", () => {
  it("normalizes request scope without copying response identity", () => {
    expect(jobListRequestScope({
      status: "success",
      ...SCOPE,
      httpStatus: 200,
      response: response()
    })).toEqual(SCOPE);
    expect(jobListRequestScope({
      status: "network-error",
      ...SCOPE,
      message: "Job list failed."
    })).toEqual(SCOPE);
    expect(jobListRequestScope({
      status: "idle"
    })).toBeUndefined();
  });

  it("publishes only a non-running continuation", () => {
    const state = {
      status: "success",
      ...SCOPE,
      httpStatus: 200,
      response: response()
    } satisfies JobListState;
    expect(jobListPageTarget(state)).toEqual({
      kind: "continuation",
      scope: SCOPE,
      cursor: CURSOR
    });
    expect(isCurrentJobList(state, SCOPE)).toBe(true);
    expect(isCurrentJobList(state, {
      ...SCOPE,
      credentialRevision: SCOPE.credentialRevision + 1
    })).toBe(false);
    expect(isCurrentJobList(state, {
      ...SCOPE,
      principalRef: "principal:other"
    })).toBe(false);
    const running = {
      status: "running",
      ...SCOPE,
      response: response(),
      loadingCursor: CURSOR
    } satisfies JobListState;
    expect(jobListPageTarget(running)).toBeUndefined();
  });

  it("rejects response identity that contradicts request scope", () => {
    const state = {
      status: "success",
      ...SCOPE,
      httpStatus: 200,
      response: {
        ...response(),
        projectRef: "project:other"
      }
    } satisfies JobListState;

    expect(jobListRequestScope(state)).toBeUndefined();
    expect(jobListPageTarget(state)).toBeUndefined();
    expect(isCurrentJobList(state, SCOPE)).toBe(false);

    const failedPage = {
      status: "problem",
      ...SCOPE,
      httpStatus: 503,
      title: "Unavailable",
      response: state.response,
      retryCursor: CURSOR
    } satisfies JobListState;
    expect(jobListRequestScope(failedPage)).toBeUndefined();
    expect(jobListPageTarget(failedPage)).toBeUndefined();
  });

  it("rejects continuation state without retained response evidence", () => {
    expect(() => runningJobList(SCOPE, null, CURSOR)).toThrow(
      "Job-list continuation requires retained response evidence."
    );
    expect(() => retainedJobPage(null, CURSOR)).toThrow(
      "Job-list retry requires retained response evidence."
    );
  });
});
