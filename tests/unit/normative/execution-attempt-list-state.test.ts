import { describe, expect, it } from "vitest";

import type {
  ExecutionAttemptListItem,
  ExecutionAttemptRef
} from "../../../src/api/job-execution-attempt-list";
import { requireJobRef } from "../../../src/api/job-ref";
import type { JobRequestScope } from "../../../src/features/workspace/job-request-scope";
import {
  executionAttemptListUpdateFromResult,
  executionAttemptPageTarget
} from "../../../src/features/workspace/execution-attempt-list-state";
import { testExecutionAttemptListCursor } from "../helpers/list-cursor-token";
import { principalRef, projectRef, providerRef } from "../helpers/public-api-refs";

const SCOPE = {
  apiOrigin: "https://api.example.test",
  credentialRevision: 2,
  principalRef: principalRef("principal:operator"),
  projectRef: projectRef("project:alpha"),
  jobRef: requireJobRef("test Job reference", "job:one")
} satisfies JobRequestScope;
const FIRST_CURSOR = testExecutionAttemptListCursor("Zmlyc3Q");
const NEXT_CURSOR = testExecutionAttemptListCursor("bmV4dA");

function attempt(
  ref: string,
  overrides: Partial<ExecutionAttemptListItem> = {}
): ExecutionAttemptListItem {
  return {
    executionAttemptRef: ref as ExecutionAttemptRef,
    providerRef: providerRef("provider:one"),
    state: "in_progress",
    startedAt: "2026-07-30T10:00:00Z",
    updatedAt: "2026-07-30T10:01:00Z",
    providerCondition: null,
    ...overrides
  } as ExecutionAttemptListItem;
}

describe("execution-attempt list state", () => {
  it("replaces a refresh with the newest lifecycle snapshot", () => {
    const prior = attempt("execution_attempt:one");
    const succeeded = attempt("execution_attempt:one", {
      state: "succeeded",
      updatedAt: "2026-07-30T10:04:00Z"
    });

    const update = executionAttemptListUpdateFromResult({
      status: "success",
      httpStatus: 200,
      response: { attempts: [succeeded], nextCursor: null }
    }, SCOPE, [prior], [FIRST_CURSOR]);

    expect(update.rejection).toBeNull();
    expect(update.state).toMatchObject({
      status: "success",
      attempts: [succeeded],
      cursorHistory: [],
      nextCursor: null
    });
  });

  it("rejects an attempt repeated from a consumed page", () => {
    const prior = attempt("execution_attempt:one");
    const failed = attempt("execution_attempt:one", {
      state: "failed",
      updatedAt: "2026-07-30T10:05:00Z",
      providerFailure: { code: "provider_error", message: "failed" }
    });

    const update = executionAttemptListUpdateFromResult({
      status: "success",
      httpStatus: 200,
      response: { attempts: [failed], nextCursor: NEXT_CURSOR }
    }, SCOPE, [prior], [], FIRST_CURSOR);

    expect(update.rejection?.cause).toBe("aggregation-conflict");
    expect(update.state).toMatchObject({
      status: "error",
      attempts: [prior],
      cursorHistory: []
    });
    expect(executionAttemptPageTarget(update.state)).toBeUndefined();
  });

  it("appends distinct attempts in keyset order", () => {
    const prior = attempt("execution_attempt:one");
    const next = attempt("execution_attempt:two", {
      providerRef: providerRef("provider:other")
    });

    const update = executionAttemptListUpdateFromResult({
      status: "success",
      httpStatus: 200,
      response: { attempts: [next], nextCursor: null }
    }, SCOPE, [prior], [], FIRST_CURSOR);

    expect(update.rejection).toBeNull();
    expect(update.state).toMatchObject({
      status: "success",
      attempts: [prior, next],
      cursorHistory: [FIRST_CURSOR],
      nextCursor: null
    });
  });

  it("rejects a cursor loop without authorizing the same continuation", () => {
    const prior = attempt("execution_attempt:one");
    const update = executionAttemptListUpdateFromResult({
      status: "success",
      httpStatus: 200,
      response: { attempts: [], nextCursor: FIRST_CURSOR }
    }, SCOPE, [prior], [FIRST_CURSOR], NEXT_CURSOR);

    expect(update.rejection?.cause).toBe("malformed-response");
    expect(update.state).toMatchObject({ attempts: [prior] });
    expect(executionAttemptPageTarget(update.state)).toBeUndefined();
  });

  it("retains the exact failed-page retry capability", () => {
    const prior = attempt("execution_attempt:one");
    const update = executionAttemptListUpdateFromResult({
      status: "error",
      cause: "request-failure",
      message: "Request failed."
    }, SCOPE, [prior], [], FIRST_CURSOR);

    expect(update.state).toMatchObject({
      status: "error",
      cause: "request-failure",
      attempts: [prior],
      retryCursor: FIRST_CURSOR
    });
    expect(executionAttemptPageTarget(update.state)).toMatchObject({
      kind: "continuation",
      cursor: FIRST_CURSOR
    });
  });

  it("does not retry a page whose client-side processing failed", () => {
    const prior = attempt("execution_attempt:one");
    const update = executionAttemptListUpdateFromResult({
      status: "error",
      cause: "response-processing-failure",
      message: "Execution-attempt response could not be processed."
    }, SCOPE, [prior], [], FIRST_CURSOR);

    expect(update.state).toMatchObject({
      status: "error",
      cause: "response-processing-failure",
      attempts: [prior]
    });
    expect(executionAttemptPageTarget(update.state)).toBeUndefined();
  });
});
