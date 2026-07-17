import { describe, expect, it } from "vitest";

import { JOB_LIST_RESPONSE_SCHEMA_ID } from "../../../src/api/contract";
import type { JobListSuccess } from "../../../src/api/job-list";
import { requireAnalysisKindRef } from "../../../src/api/analysis-kind-ref";
import { requireJobRef } from "../../../src/api/job-ref";
import { requireResourceRef } from "../../../src/api/resource-ref";
import { requireSha256Fingerprint } from "../../../src/api/sha256-fingerprint";
import {
  isCurrentJobList,
  admitJobSelection,
  jobListPageTarget,
  jobListResponseForScope,
  jobListUpdateFromResult,
  jobListRequestScope,
  retainedJobSelectionTarget,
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
    schemaId: JOB_LIST_RESPONSE_SCHEMA_ID,
    projectRef: "project:alpha",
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
      response: response()
    } satisfies JobListState;
    expect(jobListRequestScope(success)).toEqual(SCOPE);
    expect(jobListResponseForScope(success, SCOPE)).toEqual(success.response);
    expect(jobListRequestScope({
      status: "network-error",
      ...SCOPE,
      message: "Job list failed."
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

  it("issues and live-admits only retained Job membership", () => {
    const knownJob = {
      actorRef: "principal:owner",
      analysisKindRef: requireAnalysisKindRef("test AnalysisKind", "known"),
      createdAt: "2026-07-16T00:00:00Z",
      jobRef: requireJobRef("test Job", "job:known"),
      operationRef: "operation:known",
      projectRef: "project:alpha",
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
      }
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
        jobs: [{ ...knownJob, projectRef: "project:other" }]
      }
    })).toBeUndefined();
    const conflict = jobListUpdateFromResult({
      status: "success",
      httpStatus: 200,
      response: {
        ...response(),
        jobs: [{ ...knownJob, createdAt: "2026-07-17T00:00:00Z" }]
      }
    }, SCOPE, state.response, CURSOR);
    expect(conflict.state.status).toBe("aggregation-conflict");
    expect(conflict.rejection?.cause).toBe("aggregation-conflict");
  });
});
