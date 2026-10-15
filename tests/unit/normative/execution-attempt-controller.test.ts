import { describe, expect, it } from "vitest";

import type { ExecutionAttemptListItem } from "../../../src/api/job-execution-attempt-list";
import { requireJobRef } from "../../../src/api/job-ref";
import {
  createExecutionAttemptController,
  type ExecutionAttemptReadAttempt
} from "../../../src/features/workspace/execution-attempt-controller";
import type { JobRequestScope } from "../../../src/features/workspace/job-request-scope";
import { pageTarget, refreshTarget } from "../../../src/features/workspace/page-target";
import { principalRef, projectRef, providerRef } from "../helpers/public-api-refs";
import { testExecutionAttemptListCursor } from "../helpers/list-cursor-token";

const REFRESHED_AT = "2026-08-08T09:00:00Z";

const scope = {
  apiOrigin: "https://api.example.test",
  credentialRevision: 2,
  principalRef: principalRef("principal:operator"),
  projectRef: projectRef("project:alpha"),
  jobRef: requireJobRef("test Job", "job:one")
} satisfies JobRequestScope;
const attemptItem: ExecutionAttemptListItem = {
  executionAttemptRef: "execution_attempt:one" as ExecutionAttemptListItem["executionAttemptRef"],
  providerRef: providerRef("provider:one"),
  state: "in_progress",
  startedAt: "2026-07-30T10:00:00Z",
  updatedAt: "2026-07-30T10:02:00Z",
  providerCondition: {
    code: "temporarily_unavailable",
    observedAt: "2026-07-30T10:02:00Z"
  }
};
const cursor = testExecutionAttemptListCursor("page-two");

function successfulState() {
  return {
    status: "success" as const,
    ...scope,
    attempts: [attemptItem],
    cursorHistory: [],
    nextCursor: cursor
  };
}

function result(
  attempts: readonly ExecutionAttemptListItem[] = [attemptItem],
  nextCursor: typeof cursor | null = null
) {
  return {
    status: "success" as const,
    httpStatus: 200 as const,
    response: { attempts, nextCursor }
  };
}

describe("ExecutionAttempt controller", () => {
  it("does not carry refresh recency into another Job scope", () => {
    const controller = createExecutionAttemptController({
      ...successfulState(),
      lastRefreshedAt: REFRESHED_AT
    });
    const otherScope = {
      ...scope,
      jobRef: requireJobRef("other Job", "job:other")
    };

    controller.beginRead(otherScope, refreshTarget(otherScope));

    expect(controller.read()).not.toHaveProperty("lastRefreshedAt");
  });

  it("admits refresh and continuation reads with retained attempts", () => {
    const controller = createExecutionAttemptController(
      successfulState(),
      () => REFRESHED_AT
    );
    const refresh = controller.beginRead(scope, refreshTarget(scope))!;
    expect(Object.keys(refresh)).toEqual(["kind", "running"]);
    controller.completeRead(refresh, result([attemptItem], cursor));
    expect(controller.read()).toMatchObject({ lastRefreshedAt: REFRESHED_AT });
    expect(controller.ownsRead(refresh)).toBe(false);
    const continuation = controller.beginRead(
      scope,
      pageTarget(scope, cursor, [])!
    );

    expect(continuation?.running.attempts).toEqual([attemptItem]);
    expect(continuation?.running.loadingCursor).toBe(cursor);
    expect(controller.read().status).toBe("running");
    expect(controller.read()).toMatchObject({ lastRefreshedAt: REFRESHED_AT });
  });

  it("settles only the exact active attempt", () => {
    const controller = createExecutionAttemptController();
    const first = controller.beginRead(scope, refreshTarget(scope))!;
    controller.reset();
    const second = controller.beginRead(scope, refreshTarget(scope))!;
    let notifications = 0;
    controller.subscribe(() => notifications++);

    expect(controller.completeRead(first, result())).toBeUndefined();
    expect(controller.ownsRead(second)).toBe(true);
    expect(notifications).toBe(0);
  });

  it("settles coherent wrappers from running-state evidence only", () => {
    const controller = createExecutionAttemptController(successfulState());
    const attempt = controller.beginRead(scope, refreshTarget(scope))!;
    const foreignCursor = testExecutionAttemptListCursor("foreign-page");
    const forged = {
      ...attempt,
      scope: { ...scope, credentialRevision: scope.credentialRevision + 1 },
      previousAttempts: [],
      cursorHistory: [foreignCursor],
      loadingCursor: foreignCursor
    } as ExecutionAttemptReadAttempt;

    expect(controller.ownsRead(forged)).toBe(true);
    expect(controller.completeRead(forged, {
      status: "error",
      cause: "request-failure",
      message: "offline"
    })?.state).toMatchObject({
      status: "error",
      ...scope,
      attempts: [attemptItem],
      cursorHistory: []
    });
    expect(controller.read()).not.toHaveProperty("retryCursor");
  });

  it("preserves aggregation and malformed failure classifications", () => {
    const controller = createExecutionAttemptController(successfulState());
    const conflict = controller.beginRead(scope, pageTarget(scope, cursor, [])!)!;
    const duplicate = controller.completeRead(conflict, result([attemptItem]));
    expect(duplicate?.rejection?.cause).toBe("aggregation-conflict");

    const malformed = createExecutionAttemptController();
    const attempt = malformed.beginRead(scope, refreshTarget(scope))!;
    const failure = malformed.completeRead(attempt, {
      status: "error",
      cause: "response-processing-failure",
      message: "could not process"
    });
    expect(failure?.state).toMatchObject({
      status: "error",
      cause: "response-processing-failure"
    });
  });

  it("resets and exposes no generic publication", () => {
    const controller = createExecutionAttemptController(successfulState());
    let notifications = 0;
    controller.subscribe(() => notifications++);

    expect(controller.reset()).toEqual({ status: "idle" });
    expect(notifications).toBe(1);
    expect("publish" in controller).toBe(false);
    expect("revise" in controller).toBe(false);
  });

});

it("retains accepted Attempt objects and array on an equal refresh", () => {
  const initial = successfulState();
  const controller = createExecutionAttemptController(initial);
  const attempt = controller.beginRead(scope, refreshTarget(scope))!;
  expect(attempt.running.attempts).toBe(initial.attempts);
  controller.completeRead(attempt, result([{ ...attemptItem }]));
  const state = controller.read();
  if (state.status === "idle") throw new Error("Expected accepted attempts.");
  expect(state.attempts).toBe(initial.attempts);
});
