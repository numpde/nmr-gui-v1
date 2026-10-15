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
import {
  JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA_ID
} from "../../../src/api/job-analysis-result-read";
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
import { testCanonicalBase64 } from "../helpers/canonical-base64";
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
    },
    read: { status: "idle" }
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

function readResult(overrides: Record<string, unknown> = {}) {
  return {
    status: "success" as const,
    httpStatus: 200 as const,
    response: {
      schemaId: JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA_ID,
      jobRef: scope.jobRef,
      analysisResultRef: item.analysisResultRef,
      executionAttemptRef: item.executionAttemptRef,
      providerRef: item.providerRef,
      resultSchemaId: item.resultSchemaId,
      resultFingerprint: item.resultFingerprint,
      resultByteLength: item.resultByteLength,
      createdAt: item.createdAt,
      canonicalResultBase64: testCanonicalBase64("eA=="),
      ...overrides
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

  it("admits a raw result reference from one current list snapshot", () => {
    const controller = createAnalysisResultController(successfulState());
    const attempt = controller.beginResultReadRef(scope, item.analysisResultRef);
    expect(attempt).toBeDefined();
    expect(Object.keys(attempt!)).toEqual(["item", "running"]);
    expect(attempt?.item).toBe(item);
    expect(controller.read().read).toBe(attempt?.running);
    expect(controller.beginResultReadRef(scope, analysisResultRef(`analysis_result:sha256:${"d".repeat(64)}`))).toBeUndefined();
  });

  it("preserves an active result read through an unchanged list refresh", () => {
    const controller = createAnalysisResultController(
      successfulState(),
      () => REFRESHED_AT
    );
    const resultAttempt = controller.beginResultReadRef(
      scope,
      item.analysisResultRef
    )!;
    let notifications = 0;
    controller.subscribe(() => notifications++);

    const start = controller.beginListRead(scope, refreshTarget(scope));

    expect(Object.keys(start!.attempt)).toEqual(["kind", "running"]);
    expect(controller.ownsResultRead(resultAttempt)).toBe(true);
    expect(controller.read().list.status).toBe("running");
    expect(controller.read().read).toBe(resultAttempt.running);
    expect(notifications).toBe(1);
    controller.completeListRead(start!.attempt, listResult());
    expect(controller.read().list).toMatchObject({
      lastRefreshedAt: REFRESHED_AT
    });
  });

  it("preserves the selected read during a continuation", () => {
    const controller = createAnalysisResultController({
      ...successfulState(),
      read: {
        status: "error",
        ...scope,
        item,
        message: "retry"
      }
    });
    const target = pageTarget(scope, cursor, [])!;

    controller.beginListRead(scope, target);

    expect(controller.read().read.status).toBe("error");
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

  it("preserves pagination and clears read on continuation conflict", () => {
    const controller = createAnalysisResultController(successfulState());
    const first = controller.beginListRead(scope, refreshTarget(scope))!;
    controller.completeListRead(first.attempt, listResult([item], cursor));
    expect(controller.ownsListRead(first.attempt)).toBe(false);
    const resultAttempt = controller.beginResultReadRef(
      scope,
      item.analysisResultRef
    )!;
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
    expect(settlement?.resultReadInvalidated).toBe(true);
    expect(controller.ownsResultRead(resultAttempt)).toBe(false);
    expect(controller.read().list.status).toBe("error");
  });

  it("does not clear the selected read on an ordinary continuation failure", () => {
    const controller = createAnalysisResultController(successfulState());
    const readAttempt = controller.beginResultReadRef(
      scope,
      item.analysisResultRef
    )!;
    const listAttempt = controller.beginListRead(
      scope,
      pageTarget(scope, cursor, [])!
    )!;

    const settlement = controller.completeListRead(listAttempt.attempt, {
      status: "error",
      message: "offline"
    });

    expect(settlement?.resultReadInvalidated).toBe(false);
    expect(controller.ownsResultRead(readAttempt)).toBe(true);
  });

  it("admits and settles the exact selected result item", () => {
    const initial = successfulState();
    const controller = createAnalysisResultController({
      ...initial,
      list: { ...initial.list, lastRefreshedAt: REFRESHED_AT }
    });
    const attempt = controller.beginResultReadRef(scope, item.analysisResultRef)!;
    let notifications = 0;
    controller.subscribe(() => notifications++);

    const settlement = controller.completeResultRead(attempt, readResult());

    expect(settlement?.rejection).toBeNull();
    expect(controller.read().read.status).toBe("success");
    expect(controller.read().list).toMatchObject({
      lastRefreshedAt: REFRESHED_AT
    });
    expect(controller.ownsResultRead(attempt)).toBe(false);
    expect(notifications).toBe(1);
  });

  it("keeps stale result success and failure inert", () => {
    const controller = createAnalysisResultController(successfulState());
    const attempt = controller.beginResultReadRef(scope, item.analysisResultRef)!;
    controller.reset();
    let notifications = 0;
    controller.subscribe(() => notifications++);

    expect(controller.completeResultRead(attempt, readResult())).toBeUndefined();
    expect(controller.completeResultRead(attempt, {
      status: "error",
      message: "stale"
    })).toBeUndefined();
    expect(notifications).toBe(0);
  });

  it("rejects a forged result attempt with the same running state", () => {
    const controller = createAnalysisResultController(successfulState());
    const attempt = controller.beginResultReadRef(scope, item.analysisResultRef)!;
    const forged = Object.freeze({
      ...attempt,
      scope: { ...scope, credentialRevision: scope.credentialRevision + 1 }
    });

    expect(controller.completeResultRead(forged, readResult())).toBeUndefined();
    expect(controller.ownsResultRead(attempt)).toBe(true);
  });

  it("reports mismatched result metadata as malformed response", () => {
    const controller = createAnalysisResultController(successfulState());
    const attempt = controller.beginResultReadRef(scope, item.analysisResultRef)!;

    const settlement = controller.completeResultRead(attempt, readResult({
      resultByteLength: item.resultByteLength + 1
    }));

    expect(settlement?.rejection?.cause).toBe("malformed-response");
    expect(controller.read().read.status).toBe("error");
  });

  it("resets list and read in one publication", () => {
    const controller = createAnalysisResultController(successfulState());
    let notifications = 0;
    controller.subscribe(() => notifications++);

    const reset = controller.reset();

    expect(reset).toEqual({
      list: { status: "idle" },
      read: { status: "idle" }
    });
    expect(notifications).toBe(1);
    expect("publish" in controller).toBe(false);
    expect("revise" in controller).toBe(false);
  });
});

it("preserves accepted Result records and opened content through equal revalidation", () => {
  const initial = successfulState();
  const controller = createAnalysisResultController(initial);
  const read = controller.beginResultReadRef(scope, item.analysisResultRef)!;
  controller.completeResultRead(read, readResult());
  const acceptedRead = controller.read().read;
  const refresh = controller.beginListRead(scope, refreshTarget(scope))!;
  expect(controller.read().read).toBe(acceptedRead);
  controller.completeListRead(refresh.attempt, listResult([{ ...item }]));
  expect(controller.read().read).toBe(acceptedRead);
  const list = controller.read().list;
  if (list.status === "idle") throw new Error("Expected accepted results.");
  expect(list.results).toBe(initial.list.results);
});
it("preserves an opened Result outside a refreshed partial window", () => {
  const controller = createAnalysisResultController(successfulState());
  const read = controller.beginResultReadRef(scope, item.analysisResultRef)!;
  controller.completeResultRead(read, readResult());
  const accepted = controller.read().read;
  const refresh = controller.beginListRead(scope, refreshTarget(scope))!;
  controller.completeListRead(refresh.attempt, listResult([], cursor));
  expect(controller.read().read).toBe(accepted);
});

it("keeps an opened Result read when refreshed pagination is rejected", () => {
  const controller = createAnalysisResultController(successfulState());
  const opened = controller.beginResultReadRef(scope, item.analysisResultRef)!;
  const refresh = controller.beginListRead(scope, refreshTarget(scope))!;
  const settlement = controller.completeListRead(refresh.attempt, {
    status: "error", message: "Repeated page"
  }, { rejection: { cause: "aggregation-conflict", responseStatus: 200, message: "Repeated page" } });
  expect(settlement?.resultReadInvalidated).toBe(false);
  expect(controller.ownsResultRead(opened)).toBe(true);
});

it("keeps accepted Result content when a different Job supplies conflicting metadata", () => {
  const controller = createAnalysisResultController(successfulState());
  const opened = controller.beginResultReadRef(scope, item.analysisResultRef)!;
  const refresh = controller.beginListRead(scope, refreshTarget(scope))!;
  const wrong = listResult([{ ...item, resultByteLength: item.resultByteLength + 1 }]);
  const settlement = controller.completeListRead(refresh.attempt, { ...wrong, response: {
    ...wrong.response, jobRef: requireJobRef("Other Job", "job:other")
  } });
  expect(settlement?.rejection).not.toBeNull();
  expect(settlement?.resultReadInvalidated).toBe(false);
  expect(controller.ownsResultRead(opened)).toBe(true);
});
