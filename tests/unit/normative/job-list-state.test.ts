import { describe, expect, it } from "vitest";

import type { JobListSuccess } from "../../../src/api/job-list";
import { requireResourceRef } from "../../../src/api/resource-ref";
import {
  admitJobListPage,
  isCurrentJobList,
  jobListPageTarget,
  jobListRequestScope,
  retainedJobPage,
  runningJobList,
  type JobListRequestScope,
  type JobListState
} from "../../../src/features/workspace/job-list-state";
import { testJobListCursor } from "../helpers/list-cursor-token";

const API_ORIGIN = "https://api.example.test";
const OTHER_API_ORIGIN = "https://other-api.example.test";
const PROJECT_REF = requireResourceRef("test Project reference", "project:alpha");
const OTHER_PROJECT_REF = requireResourceRef(
  "other test Project reference",
  "project:other"
);
const CURSOR = testJobListCursor("page_two");
const SCOPE = {
  apiOrigin: API_ORIGIN,
  projectRef: PROJECT_REF
} satisfies JobListRequestScope;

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
      apiOrigin: API_ORIGIN,
      projectRef: PROJECT_REF,
      httpStatus: 200,
      response: response()
    })).toEqual(SCOPE);
    expect(jobListRequestScope({
      status: "network-error",
      ...SCOPE,
      message: "Job list failed."
    })).toEqual(SCOPE);
    expect(jobListRequestScope({
      status: "not-ready",
      message: "Select a Project."
    })).toBeUndefined();
  });

  it("admits only the current scope's exact published continuation", () => {
    const state = {
      status: "success",
      apiOrigin: API_ORIGIN,
      projectRef: PROJECT_REF,
      httpStatus: 200,
      response: response()
    } satisfies JobListState;
    const target = { ...SCOPE, cursor: CURSOR };

    expect(admitJobListPage(state, SCOPE, target)).toEqual(target);
    expect(jobListPageTarget(state)).toEqual(target);
    expect(admitJobListPage(state, SCOPE, {
      ...target,
      projectRef: OTHER_PROJECT_REF
    })).toBeUndefined();
    expect(admitJobListPage(state, {
      ...SCOPE,
      projectRef: OTHER_PROJECT_REF
    }, target)).toBeUndefined();
    expect(admitJobListPage(state, SCOPE, {
      ...target,
      cursor: testJobListCursor("page_one")
    })).toBeUndefined();
    expect(admitJobListPage(state, {
      ...SCOPE,
      apiOrigin: OTHER_API_ORIGIN
    }, target)).toBeUndefined();
    expect(admitJobListPage(state, SCOPE, {
      ...target,
      apiOrigin: OTHER_API_ORIGIN
    })).toBeUndefined();
    const running = {
      status: "running",
      ...SCOPE,
      response: response(),
      loadingCursor: CURSOR
    } satisfies JobListState;
    expect(admitJobListPage(running, SCOPE, target)).toBeUndefined();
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
    expect(isCurrentJobList(state, API_ORIGIN, PROJECT_REF)).toBe(false);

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
    expect(admitJobListPage(failedPage, SCOPE, {
      ...SCOPE,
      cursor: CURSOR
    })).toBeUndefined();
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
