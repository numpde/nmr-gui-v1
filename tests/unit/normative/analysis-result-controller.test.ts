import {
  analysisResultRef,
  executionAttemptRef,
  principalRef,
  projectRef,
  providerRef
} from "../helpers/public-api-refs";
import { describe, expect, it } from "vitest";

import {
  JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID
} from "../../../src/api/job-analysis-result-list";
import type { AnalysisResultListItem } from "../../../src/api/job-analysis-result-list";
import { requireJobRef } from "../../../src/api/job-ref";
import { requireSha256Fingerprint } from "../../../src/api/sha256-fingerprint";
import {
  createAnalysisResultController,
  type AnalysisResultState,
  type AnalysisResultListAttempt
} from "../../../src/features/workspace/analysis-result-controller";
import type {
  AnalysisResultListState
} from "../../../src/features/workspace/analysis-result-state";
import { jobRequestScope } from "../../../src/features/workspace/job-request-scope";
import { pageTarget, refreshTarget } from "../../../src/features/workspace/page-target";
import { testAnalysisResultListCursor } from "../helpers/list-cursor-token";
import { testResultSchemaId } from "../helpers/result-schema-id";

const REFRESHED_AT = "2026-08-08T09:00:00Z";

const projectScope = {
  apiOrigin: "https://api.example.test",
  credentialRevision: 3,
  principalRef: principalRef("principal:owner"),
  projectRef: projectRef("project:alpha")
};
const scope = jobRequestScope(
  projectScope,
  requireJobRef("test Job", "job:one")
);
const item: AnalysisResultListItem = {
  analysisResultRef: analysisResultRef(`analysis_result:sha256:${"a".repeat(64)}`),
  executionAttemptRef: executionAttemptRef(
    `execution_attempt:sha256:${"b".repeat(64)}`
  ),
  providerRef: providerRef("provider:one"),
  resultSchemaId: testResultSchemaId("nmr.result.v1"),
  resultFingerprint: requireSha256Fingerprint(
    "test result fingerprint",
    `sha256:${"c".repeat(64)}`
  ),
  resultByteLength: 7,
  createdAt: "2026-07-16T00:00:00Z"
};
const cursor = testAnalysisResultListCursor("page-two");

type SuccessfulAnalysisResultState = Omit<AnalysisResultState, "list"> & {
  list: Extract<AnalysisResultListState, { status: "success" }>;
};

function successfulState(): SuccessfulAnalysisResultState {
  return {
    list: {
      status: "success",
      ...scope,
      results: [item],
      cursorHistory: [],
      nextCursor: cursor
    }
  };
}

function listResult(
  results: readonly AnalysisResultListItem[] = [item],
  nextCursor: typeof cursor | null = null
) {
  return {
    status: "success" as const,
    httpStatus: 200 as const,
    response: {
      schemaId: JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID,
      jobRef: scope.jobRef,
      results,
      nextCursor
    }
  };
}

describe("AnalysisResult controller", () => {
  it("does not carry refresh recency into another Job scope", () => {
    const initial = successfulState();
    const controller = createAnalysisResultController({
      ...initial,
      list: { ...initial.list, lastRefreshedAt: REFRESHED_AT }
    });
    const otherScope = {
      ...scope,
      jobRef: requireJobRef("other Job", "job:other")
    };

    controller.beginListRead(otherScope, refreshTarget(otherScope));

    expect(controller.read().list).not.toHaveProperty("lastRefreshedAt");
  });

  it("publishes one refresh start and records accepted refresh recency", () => {
    const controller = createAnalysisResultController(
      successfulState(),
      () => REFRESHED_AT
    );
    let notifications = 0;
    controller.subscribe(() => notifications++);

    const start = controller.beginListRead(scope, refreshTarget(scope));

    expect(Object.keys(start!.attempt)).toEqual(["kind", "running"]);
    expect(controller.read().list.status).toBe("running");
    expect(notifications).toBe(1);
    controller.completeListRead(start!.attempt, listResult());
    expect(controller.read().list).toMatchObject({
      lastRefreshedAt: REFRESHED_AT
    });
  });

  it("keeps stale list settlements inert", () => {
    const controller = createAnalysisResultController();
    const first = controller.beginListRead(scope, refreshTarget(scope))!;
    controller.reset();
    const second = controller.beginListRead(scope, refreshTarget(scope))!;
    let notifications = 0;
    controller.subscribe(() => notifications++);

    expect(controller.completeListRead(first.attempt, listResult())).toBeUndefined();
    expect(notifications).toBe(0);
    expect(controller.ownsListRead(second.attempt)).toBe(true);
  });

  it("settles coherent list wrappers from running-state evidence only", () => {
    const controller = createAnalysisResultController(successfulState());
    const start = controller.beginListRead(scope, refreshTarget(scope))!;
    const foreignCursor = testAnalysisResultListCursor("foreign-page");
    const forged = {
      ...start.attempt,
      scope: { ...scope, credentialRevision: scope.credentialRevision + 1 },
      previousResults: [],
      cursorHistory: [foreignCursor],
      loadingCursor: foreignCursor
    } as AnalysisResultListAttempt;

    expect(controller.ownsListRead(forged)).toBe(true);
    expect(controller.completeListRead(forged, {
      status: "error",
      message: "offline"
    })).toBeDefined();
    expect(controller.read().list).toMatchObject({
      status: "error",
      ...scope,
      results: [item],
      cursorHistory: []
    });
    expect(controller.read().list).not.toHaveProperty("retryCursor");
  });

  it("preserves pagination and retained results on continuation conflict", () => {
    const controller = createAnalysisResultController(successfulState());
    const first = controller.beginListRead(scope, refreshTarget(scope))!;
    controller.completeListRead(first.attempt, listResult([item], cursor));
    expect(controller.ownsListRead(first.attempt)).toBe(false);
    const nextTarget = pageTarget(scope, cursor, [])!;
    const second = controller.beginListRead(scope, nextTarget)!;
    const conflicting = {
      ...item,
      resultFingerprint: requireSha256Fingerprint(
        "conflicting fingerprint",
        `sha256:${"d".repeat(64)}`
      )
    };
    const settlement = controller.completeListRead(
      second.attempt,
      listResult([conflicting], null)
    );

    expect(settlement?.rejection?.cause).toBe("aggregation-conflict");
    expect(controller.read().list).toMatchObject({ status: "error", results: [item], retryCursor: cursor });
  });

  it("preserves results and the exact retry cursor on continuation failure", () => {
    const controller = createAnalysisResultController(successfulState());
    const listAttempt = controller.beginListRead(
      scope,
      pageTarget(scope, cursor, [])!
    )!;

    const settlement = controller.completeListRead(listAttempt.attempt, {
      status: "error",
      message: "offline"
    });
    expect(settlement?.rejection).toBeNull();
    expect(controller.read().list).toMatchObject({ status: "error", results: [item], retryCursor: cursor });

  });

  it("resets the list in one publication", () => {
    const controller = createAnalysisResultController(successfulState());
    let notifications = 0;
    controller.subscribe(() => notifications++);

    const reset = controller.reset();

    expect(reset).toEqual({
      list: { status: "idle" },
    });
    expect(notifications).toBe(1);
    expect("publish" in controller).toBe(false);
    expect("revise" in controller).toBe(false);
  });
});

it("preserves accepted Result records through equal revalidation", () => {
  const initial = successfulState();
  const controller = createAnalysisResultController(initial);
  const refresh = controller.beginListRead(scope, refreshTarget(scope))!;
  controller.completeListRead(refresh.attempt, listResult([{ ...item }]));
  const list = controller.read().list;
  if (list.status === "idle") throw new Error("Expected accepted results.");
  expect(list.results).toBe(initial.list.results);
});

it("retains accepted Results when refreshed pagination is rejected", () => {
  const controller = createAnalysisResultController(successfulState());
  const refresh = controller.beginListRead(scope, refreshTarget(scope))!;
  const settlement = controller.completeListRead(refresh.attempt, {
    status: "error", message: "Repeated page"
  }, { rejection: { cause: "aggregation-conflict", responseStatus: 200, message: "Repeated page" } });
  expect(settlement?.rejection?.cause).toBe("aggregation-conflict");
  expect(controller.read().list).toMatchObject({ status: "error", results: [item], cause: "aggregation-conflict" });
});

it("retains accepted Results when another Job supplies conflicting metadata", () => {
  const controller = createAnalysisResultController(successfulState());
  const refresh = controller.beginListRead(scope, refreshTarget(scope))!;
  const wrong = listResult([{ ...item, resultByteLength: item.resultByteLength + 1 }]);
  const settlement = controller.completeListRead(refresh.attempt, { ...wrong, response: {
    ...wrong.response, jobRef: requireJobRef("Other Job", "job:other")
  } });
  expect(settlement?.rejection?.cause).toBe("malformed-response");
  expect(controller.read().list).toMatchObject({ status: "error", results: [item] });
});
