import { describe, expect, it } from "vitest";

import type { ExecutionAttemptListItem } from "../../../src/api/job-execution-attempt-list";
import { requireJobRef } from "../../../src/api/job-ref";
import {
  createExecutionAttemptController
} from "../../../src/features/workspace/execution-attempt-controller";
import type { JobRequestScope } from "../../../src/features/workspace/job-request-scope";
import { pageTarget, refreshTarget } from "../../../src/features/workspace/page-target";
import { projectRef, providerRef } from "../helpers/public-api-refs";
import { testExecutionAttemptListCursor } from "../helpers/list-cursor-token";

const scope = {
  apiOrigin: "https://api.example.test",
  credentialRevision: 2,
  principalRef: "principal:operator",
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
  it("admits refresh and continuation reads with retained attempts", () => {
    const controller = createExecutionAttemptController(successfulState());
    const refresh = controller.beginRead(scope, refreshTarget(scope))!;
    controller.completeRead(refresh, result([attemptItem], cursor));
    const continuation = controller.beginRead(
      scope,
      pageTarget(scope, cursor, [])!
    );

    expect(continuation?.previousAttempts).toEqual([attemptItem]);
    expect(continuation?.loadingCursor).toBe(cursor);
    expect(controller.read().status).toBe("running");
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

  it("rejects a forged attempt with the same running state", () => {
    const controller = createExecutionAttemptController();
    const attempt = controller.beginRead(scope, refreshTarget(scope))!;
    const forged = Object.freeze({
      ...attempt,
      scope: { ...scope, credentialRevision: scope.credentialRevision + 1 }
    });

    expect(controller.completeRead(forged, result())).toBeUndefined();
    expect(controller.ownsRead(attempt)).toBe(true);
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
