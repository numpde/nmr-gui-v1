import { describe, expect, it } from "vitest";

import { JOB_LIST_RESPONSE_SCHEMA_ID } from "../../../src/api/contract";
import type { JobListSuccess } from "../../../src/api/job-list";
import { requireAnalysisKindRef } from "../../../src/api/analysis-kind-ref";
import { requireJobRef } from "../../../src/api/job-ref";
import { requireJobDescription } from "../../../src/api/job-description";
import { requireOperationRef } from "../../../src/api/operation-ref";
import { requirePrincipalRef } from "../../../src/api/principal-ref";
import { requireProjectRef } from "../../../src/api/project-ref";
import { requireSha256Fingerprint } from "../../../src/api/sha256-fingerprint";
import {
  isCurrentJobList,
  admitJobSelection,
  jobListPageTarget,
  jobListResponseForScope,
  jobListUpdateFromResult,
  jobListRequestScope,
  markRetainedJobCancelled,
  mergeRetainedJobSnapshot,
  retainedJobObservation,
  retainedJobSelectionTarget,
  retainedJobPage,
  runningJobList,
  type JobListState
} from "../../../src/features/workspace/job-list-state";
import type { ProjectRequestScope } from "../../../src/features/workspace/project-request-scope";
import { testJobListCursor } from "../helpers/list-cursor-token";

const API_ORIGIN = "https://api.example.test";
const PROJECT_REF = requireProjectRef("test Project reference", "project:alpha");
const CURSOR = testJobListCursor("page_two");
const SCOPE = {
  apiOrigin: API_ORIGIN,
  credentialRevision: 3,
  principalRef: "principal:owner",
  projectRef: PROJECT_REF
} satisfies ProjectRequestScope;

function response(): JobListSuccess {
  return {
    schemaId: JOB_LIST_RESPONSE_SCHEMA_ID,
    projectRef: PROJECT_REF,
    jobs: [],
    nextCursor: CURSOR
  };
}

describe("Job-list state authority", () => {
  it("normalizes request scope without copying response identity", () => {
    const success = {
      status: "success",
      ...SCOPE,
      httpStatus: 200,
      response: response(),
      cursorHistory: []
    } satisfies JobListState;
    expect(jobListRequestScope(success)).toEqual(SCOPE);
    expect(jobListResponseForScope(success, SCOPE)).toEqual(success.response);
    expect(jobListRequestScope({
      status: "network-error",
      ...SCOPE,
      message: "Job list failed.",
      cursorHistory: []
    })).toEqual(SCOPE);
    expect(jobListRequestScope({
      status: "idle"
    })).toBeUndefined();
    expect(jobListResponseForScope(success, {
      ...SCOPE,
      credentialRevision: SCOPE.credentialRevision + 1
    })).toBeNull();
  });

  it("publishes only a non-running continuation", () => {
    const state = {
      status: "success",
      ...SCOPE,
      httpStatus: 200,
      response: response(),
      cursorHistory: []
    } satisfies JobListState;
    expect(jobListPageTarget(state)).toEqual({
      kind: "continuation",
      scope: SCOPE,
      cursor: CURSOR,
      consumedCursors: []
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
      cursorHistory: [],
      loadingCursor: CURSOR
    } satisfies JobListState;
    expect(jobListPageTarget(running)).toBeUndefined();
    expect(retainedJobObservation(running, SCOPE)).toBe("current");
    expect(retainedJobObservation(
      runningJobList(SCOPE, response(), []),
      SCOPE
    )).toBe("retained");
    expect(retainedJobObservation({
      status: "network-error",
      ...SCOPE,
      message: "Continuation failed.",
      response: response(),
      retryCursor: CURSOR,
      cursorHistory: []
    }, SCOPE)).toBe("current");
    expect(retainedJobObservation({
      status: "network-error",
      ...SCOPE,
      message: "Refresh failed.",
      response: response(),
      cursorHistory: []
    }, SCOPE)).toBe("retained");
  });

  it("rejects response identity that contradicts request scope", () => {
    const state = {
      status: "success",
      ...SCOPE,
      httpStatus: 200,
      response: {
        ...response(),
        projectRef: requireProjectRef("other Project", "project:other")
      },
      cursorHistory: []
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
      cursorHistory: [],
      retryCursor: CURSOR
    } satisfies JobListState;
    expect(jobListRequestScope(failedPage)).toBeUndefined();
    expect(jobListPageTarget(failedPage)).toBeUndefined();
  });

  it("rejects continuation state without retained response evidence", () => {
    expect(() => runningJobList(SCOPE, null, [], CURSOR)).toThrow(
      "Job-list continuation requires retained response evidence."
    );
    expect(() => retainedJobPage(null, CURSOR)).toThrow(
      "Job-list retry requires retained response evidence."
    );
  });

  it("issues and live-admits only retained Job membership", () => {
    const knownJob = {
      actorRef: requirePrincipalRef("test principal", "principal:owner"),
      analysisKindRef: requireAnalysisKindRef("test AnalysisKind", "known"),
      createdAt: "2026-07-16T00:00:00Z",
      description: requireJobDescription(
        "test Job description",
        "Initial description"
      ),
      jobRef: requireJobRef("test Job", "job:known"),
      operationRef: requireOperationRef("test operation", "operation:known"),
      projectRef: PROJECT_REF,
      requestFingerprint: requireSha256Fingerprint(
        "test request fingerprint",
        `sha256:${"a".repeat(64)}`
      ),
      specificationFingerprint: requireSha256Fingerprint(
        "test specification fingerprint",
        `sha256:${"b".repeat(64)}`
      ),
      state: "submitted"
    } satisfies JobListSuccess["jobs"][number];
    const state = {
      status: "success",
      ...SCOPE,
      httpStatus: 200,
      response: {
        ...response(),
        jobs: [knownJob]
      },
      cursorHistory: []
    } satisfies JobListState;
    const target = retainedJobSelectionTarget(state, knownJob.jobRef);
    expect(target).toBeDefined();
    expect(admitJobSelection(state, SCOPE, target!)).toEqual(target);
    expect(retainedJobSelectionTarget(
      state,
      requireJobRef("missing Job", "job:missing")
    ))
      .toBeUndefined();
    expect(admitJobSelection({ ...state, response: response() }, SCOPE, target!))
      .toBeUndefined();
    expect(jobListRequestScope({
      ...state,
      response: {
        ...state.response,
        jobs: [{
          ...knownJob,
          projectRef: requireProjectRef("other Project", "project:other")
        }]
      }
    })).toBeUndefined();
    const conflict = jobListUpdateFromResult({
      status: "success",
      httpStatus: 200,
      response: {
        ...response(),
        jobs: [{ ...knownJob, createdAt: "2026-07-17T00:00:00Z" }],
        nextCursor: null
      }
    }, SCOPE, state.response, [], CURSOR);
    expect(conflict.state.status).toBe("aggregation-conflict");
    expect(conflict.rejection?.cause).toBe("aggregation-conflict");

    const firstCursor = testJobListCursor("page_one");
    const secondCursor = testJobListCursor("page_two");
    const cycle = jobListUpdateFromResult({
      status: "success",
      httpStatus: 200,
      response: {
        ...response(),
        jobs: [],
        nextCursor: firstCursor
      }
    }, SCOPE, state.response, [firstCursor], secondCursor);
    expect(cycle.state).toMatchObject({
      status: "malformed-success",
      cursorHistory: [firstCursor],
      retryCursor: secondCursor
    });
    expect(cycle.rejection?.cause).toBe("malformed-response");

    const changedDescription = requireJobDescription(
      "changed Job description",
      "Updated description"
    );
    const refreshed = jobListUpdateFromResult({
      status: "success",
      httpStatus: 200,
      response: {
        ...response(),
        jobs: [{ ...knownJob, description: changedDescription }]
      }
    }, SCOPE, state.response, []);
    expect(refreshed.state).toMatchObject({
      status: "success",
      response: { jobs: [{ description: changedDescription }] }
    });
    expect(refreshed.rejection).toBeNull();

    const merged = mergeRetainedJobSnapshot(
      state,
      { ...knownJob, description: changedDescription }
    );
    expect(merged).toMatchObject({
      status: "success",
      response: { jobs: [{ description: changedDescription }] }
    });
    expect(mergeRetainedJobSnapshot(
      state,
      { ...knownJob, createdAt: "2026-07-17T00:00:00Z" }
    )).toBeUndefined();

    const cancelled = markRetainedJobCancelled(state, knownJob.jobRef);
    if (cancelled.status !== "success") {
      throw new Error("Expected retained Job-list success.");
    }
    expect(cancelled.response.jobs[0]?.state).toBe("cancelled");
    expect(Object.isFrozen(cancelled.response.jobs[0])).toBe(true);

    const interruptedPage = markRetainedJobCancelled(
      runningJobList(SCOPE, state.response, [], CURSOR),
      knownJob.jobRef
    );
    expect(interruptedPage).toMatchObject({
      status: "invalid",
      response: { jobs: [{ state: "cancelled" }] },
      retryCursor: CURSOR,
      cursorHistory: []
    });
    expect("httpStatus" in interruptedPage).toBe(false);
    expect(isCurrentJobList(interruptedPage, SCOPE)).toBe(false);
    expect(retainedJobObservation(interruptedPage, SCOPE)).toBe("current");
    expect(jobListPageTarget(interruptedPage)).toEqual({
      kind: "continuation",
      scope: SCOPE,
      cursor: CURSOR,
      consumedCursors: []
    });

    const interruptedRefresh = markRetainedJobCancelled(
      runningJobList(SCOPE, state.response, []),
      knownJob.jobRef
    );
    expect(interruptedRefresh).toMatchObject({
      status: "invalid",
      response: { jobs: [{ state: "cancelled" }] },
      cursorHistory: []
    });
    expect("retryCursor" in interruptedRefresh).toBe(false);

    const interruptedInitialList = markRetainedJobCancelled(
      runningJobList(SCOPE, null, []),
      knownJob.jobRef
    );
    expect(interruptedInitialList).toMatchObject({
      status: "invalid",
      cursorHistory: []
    });
    expect("response" in interruptedInitialList).toBe(false);
    expect(jobListPageTarget(interruptedInitialList)).toBeUndefined();
    expect(mergeRetainedJobSnapshot(
      state,
      { ...knownJob, jobRef: requireJobRef("other Job", "job:other") }
    )).toBeUndefined();
  });
});
