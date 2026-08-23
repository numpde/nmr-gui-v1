import { describe, expect, it } from "vitest";

import { JOB_LIST_RESPONSE_SCHEMA_ID } from "../../../src/api/contract";
import { requireJobDescription } from "../../../src/api/job-description";
import type { JobListItem, JobListSuccess } from "../../../src/api/job-list";
import { requireJobRef } from "../../../src/api/job-ref";
import type { JobListCursorToken } from "../../../src/api/list-cursor-token";
import { jobListPanelModel } from "../../../src/features/workspace/job-list-panel-model";
import type { JobListState } from "../../../src/features/workspace/job-list-state";
import type { ProjectRequestScope } from "../../../src/features/workspace/project-request-scope";
import { principalRef, projectRef } from "../helpers/public-api-refs";
import { testJobListCursor } from "../helpers/list-cursor-token";

const scope = {
  apiOrigin: "https://api.example.test",
  credentialRevision: 3,
  principalRef: principalRef("principal:owner"),
  projectRef: projectRef("project:one")
} satisfies ProjectRequestScope;
const idleDescriptionUpdate = { status: "idle" } as const;
const preparingDescriptionUpdate = {
  status: "preparing" as const,
  apiOrigin: scope.apiOrigin,
  actorRef: scope.principalRef,
  projectRef: scope.projectRef,
  jobRef: requireJobRef("description update Job", "job:description"),
  description: requireJobDescription(
    "description update",
    "Updated description"
  )
};

function job(index = 1): JobListItem {
  const digit = String(index);
  return {
    submitterRef: "principal:owner",
    analysisKindRef: "analysis_kind:test",
    createdAt: "2026-07-18T12:00:00Z",
    description: requireJobDescription("Job description", `Job ${index}`),
    jobRef: requireJobRef(
      `Job ${index}`,
      `job:${digit.repeat(32)}`
    ),
    operationRef: `operation:${digit.repeat(8)}-${digit.repeat(4)}-4${digit.repeat(3)}-8${digit.repeat(3)}-${digit.repeat(12)}`,
    projectRef: scope.projectRef,
    requestFingerprint: `sha256:${digit.repeat(64)}`,
    specificationFingerprint: `sha256:${digit.repeat(64)}`,
    state: "open"
  } as JobListItem;
}

function response(
  jobs: readonly JobListItem[],
  nextCursor: JobListCursorToken | null = null
): JobListSuccess {
  return {
    schemaId: JOB_LIST_RESPONSE_SCHEMA_ID,
    projectRef: scope.projectRef,
    jobs,
    nextCursor
  };
}

function success(
  jobs: readonly JobListItem[],
  nextCursor: JobListCursorToken | null = null
): JobListState {
  return {
    status: "success",
    ...scope,
    httpStatus: 200,
    response: response(jobs, nextCursor),
    cursorHistory: []
  };
}

function model(state: JobListState) {
  return jobListPanelModel({
    state,
    currentScope: scope,
    selectedJobRef: null,
    selectionDisabled: false,
    selectedProjectRef: scope.projectRef,
    descriptionUpdate: idleDescriptionUpdate
  });
}

describe("Job-list panel model", () => {
  it("projects idle and initial loading", () => {
    expect(model({ status: "idle" })).toMatchObject({
      readBlocked: false,
      header: { busy: false },
      body: { kind: "idle" }
    });
    expect(model({
      status: "running",
      ...scope,
      response: null,
      cursorHistory: []
    })).toMatchObject({
      header: { busy: true },
      body: { kind: "initial-loading", message: "Loading jobs." }
    });
  });

  it("projects blocked header messages without replacing stable project scope", () => {
    const noProject = jobListPanelModel({
      state: { status: "idle" },
      currentScope: undefined,
      selectedJobRef: null,
      selectionDisabled: false,
      selectedProjectRef: null,
      descriptionUpdate: idleDescriptionUpdate
    });
    expect(noProject).toMatchObject({
      readBlocked: true,
      header: { context: { kind: "message", message: "No project selected." } }
    });

    const descriptionMutating = jobListPanelModel({
      state: { status: "idle" },
      currentScope: scope,
      selectedJobRef: null,
      selectionDisabled: false,
      selectedProjectRef: scope.projectRef,
      descriptionUpdate: preparingDescriptionUpdate
    });
    expect(descriptionMutating).toMatchObject({
      readBlocked: true,
      header: {
        context: {
          kind: "message",
          message: "Finish updating the description before loading Jobs."
        }
      }
    });

    const running = jobListPanelModel({
      state: {
        status: "running",
        ...scope,
        response: null,
        cursorHistory: []
      },
      currentScope: scope,
      selectedJobRef: null,
      selectionDisabled: false,
      selectedProjectRef: scope.projectRef,
      descriptionUpdate: idleDescriptionUpdate
    });
    expect(running).toMatchObject({
      readBlocked: true,
      header: {
        context: { kind: "selected-project", projectRef: scope.projectRef }
      }
    });
  });

  it("projects empty, singular, and plural success", () => {
    expect(model(success([])).body).toMatchObject({
      kind: "content",
      summaryMessage: "No jobs."
    });
    expect(model(success([job()])).body).toMatchObject({
      kind: "content",
      summaryMessage: "1 job."
    });
    expect(model(success([job(), job(2)])).body).toMatchObject({
      kind: "content",
      summaryMessage: "2 jobs."
    });
  });

  it("projects refresh and continuation loading with retained Jobs", () => {
    const retained = response([job()]);
    expect(model({
      status: "running",
      ...scope,
      response: retained,
      cursorHistory: []
    }).body).toMatchObject({
      kind: "content",
      summaryMessage: "Refreshing jobs. 1 previously loaded job remains visible.",
      continuation: null
    });
    expect(model({
      status: "running",
      ...scope,
      response: retained,
      cursorHistory: [],
      loadingCursor: testJobListCursor("page-two")
    }).body).toMatchObject({
      kind: "content",
      summaryMessage: "Loading more jobs. 1 already loaded.",
      continuation: { state: "busy" }
    });
  });

  it("projects refresh and continuation failures with exact retry commands", () => {
    const retained = response([job()]);
    expect(model({
      status: "network-error",
      ...scope,
      message: "offline",
      response: retained,
      cursorHistory: []
    }).body).toMatchObject({
      kind: "content",
      failure: {
        message: "Network error: offline",
        command: "refresh",
        label: "Retry jobs"
      },
      summaryMessage: "1 previously loaded job remains visible."
    });
    expect(model({
      status: "timeout",
      ...scope,
      message: "timed out",
      response: retained,
      retryCursor: testJobListCursor("page-two"),
      cursorHistory: []
    }).body).toMatchObject({
      kind: "content",
      failure: {
        message: "timed out",
        command: "continue",
        label: "Retry loading more jobs"
      },
      summaryMessage: "The next page could not be loaded. 1 job remains visible."
    });
  });

  it("preserves every failure classification", () => {
    const cases: readonly [JobListState, string][] = [
      [{ status: "invalid", ...scope, message: "invalid", cursorHistory: [] }, "invalid"],
      [{ status: "authentication-failure", ...scope, httpStatus: 401, title: "No", cursorHistory: [] }, "Authentication failure (401): No"],
      [{ status: "problem", ...scope, httpStatus: 503, title: "Down", cursorHistory: [] }, "Problem (503): Down"],
      [{ status: "malformed-success", ...scope, httpStatus: 200, title: "Bad", cursorHistory: [] }, "Malformed job-list response (200): Bad"],
      [{ status: "aggregation-conflict", ...scope, httpStatus: 200, title: "Conflict", cursorHistory: [] }, "Job-list conflict (200): Conflict"],
      [{ status: "response-too-large", ...scope, httpStatus: 200, message: "Large", cursorHistory: [] }, "Large (200)"]
    ];
    for (const [state, message] of cases) {
      expect(model(state).body).toMatchObject({
        kind: "content",
        failure: { message }
      });
    }
  });

  it("projects continuation and selection state", () => {
    const snapshot = job();
    const projected = jobListPanelModel({
      state: success([snapshot], testJobListCursor("page-two")),
      currentScope: scope,
      selectedJobRef: snapshot.jobRef,
      selectionDisabled: true,
      selectedProjectRef: scope.projectRef,
      descriptionUpdate: idleDescriptionUpdate
    });
    expect(projected.body).toMatchObject({
      kind: "content",
      selectedJobRef: snapshot.jobRef,
      selectionDisabled: true,
      continuation: { state: "ready" }
    });
  });

  it("hides list evidence after any rendered Project-scope drift", () => {
    const state = success([job()], testJobListCursor("page-two"));
    const driftedScopes: readonly ProjectRequestScope[] = [
      { ...scope, apiOrigin: "https://other.example.test" },
      { ...scope, credentialRevision: 4 },
      { ...scope, principalRef: principalRef("principal:other") },
      { ...scope, projectRef: projectRef("project:other") }
    ];
    for (const currentScope of driftedScopes) {
      const projected = jobListPanelModel({
        state,
        currentScope,
        selectedJobRef: null,
        selectionDisabled: false,
        selectedProjectRef: currentScope.projectRef,
        descriptionUpdate: idleDescriptionUpdate
      });
      expect(projected).toMatchObject({
        header: { busy: false },
        body: { kind: "idle" }
      });
    }
  });

  it("copies only rendered facts into a deeply frozen graph", () => {
    const snapshot = job();
    const source = success([snapshot], testJobListCursor("page-two"));
    const projected = model(source);
    const forbidden = new Set([
      "scope", "target", "cursor", "cursorHistory", "loadingCursor",
      "nextCursor", "retryCursor", "response", "snapshot", "attempt", "apiOrigin",
      "credentialRevision", "principalRef", "operationRef",
      "requestFingerprint", "specificationFingerprint"
    ]);
    const seen = new Set<unknown>();
    function inspect(value: unknown): void {
      if (value === null || typeof value !== "object" || seen.has(value)) return;
      seen.add(value);
      expect(Object.isFrozen(value)).toBe(true);
      expect(value).not.toBe(source);
      expect(value).not.toBe(snapshot);
      for (const [key, child] of Object.entries(value)) {
        expect(forbidden.has(key)).toBe(false);
        inspect(child);
      }
    }
    inspect(projected);
    expect(Object.keys(projected.body.kind === "content"
      ? projected.body.items[0] ?? {}
      : {}).sort()).toEqual([
        "jobRef",
        "description",
        "createdAt",
        "analysisKindRef",
        "state"
      ].sort());
  });
});
