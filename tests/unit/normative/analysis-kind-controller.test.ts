import { describe, expect, it } from "vitest";

import {
  ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID
} from "../../../src/api/analysis-kind-list";
import type { AnalysisKindListItem } from "../../../src/api/analysis-kind-list";
import {
  createAnalysisKindController,
  type AnalysisKindReadAttempt
} from "../../../src/features/workspace/analysis-kind-controller";
import type { ProjectRequestScope } from "../../../src/features/workspace/project-request-scope";
import { refreshTarget } from "../../../src/features/workspace/page-target";
import { analysisKindRef, principalRef, projectRef } from "../helpers/public-api-refs";
import { testAnalysisKindListCursor } from "../helpers/list-cursor-token";

const REFRESHED_AT = "2026-08-08T09:00:00Z";

const SCOPE = {
  apiOrigin: "https://api.example.test",
  credentialRevision: 1,
  principalRef: principalRef("principal:owner"),
  projectRef: projectRef("project:alpha")
} satisfies ProjectRequestScope;
const KIND = analysisKindRef("predict");
const OTHER_KIND = analysisKindRef("other");
const CURSOR = testAnalysisKindListCursor("page_two");

function kind(ref = KIND, name = "Kind"): AnalysisKindListItem {
  return { analysisKindRef: ref, name };
}

function success(
  analysisKinds: readonly AnalysisKindListItem[],
  nextCursor: ReturnType<typeof testAnalysisKindListCursor> | null = null
) {
  return {
    status: "success" as const,
    httpStatus: 200 as const,
    response: {
      schemaId: ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID,
      projectRef: SCOPE.projectRef,
      analysisKinds,
      nextCursor
    }
  };
}

describe("AnalysisKindController", () => {
  it("keeps a newer read started during running-state publication", () => {
    const controller = createAnalysisKindController();
    let nested: AnalysisKindReadAttempt | undefined;
    let changed = false;
    controller.subscribe(() => {
      if (!changed && controller.read().status === "running") {
        changed = true;
        controller.reset();
        nested = controller.beginRead(SCOPE, refreshTarget(SCOPE));
      }
    });

    const first = controller.beginRead(SCOPE, refreshTarget(SCOPE));

    expect(first && controller.ownsRead(first, SCOPE)).toBe(false);
    expect(nested && controller.ownsRead(nested, SCOPE)).toBe(true);
    expect(nested && controller.completeRead(nested, success([kind()]), {
      currentScope: SCOPE, selectedAnalysisKindRef: null, allowSelectionChange: true
    })).toBeDefined();
  });

  it("keeps a newer read started during settlement publication", () => {
    const controller = createAnalysisKindController();
    const first = controller.beginRead(SCOPE, refreshTarget(SCOPE))!;
    let nested: AnalysisKindReadAttempt | undefined;
    controller.subscribe(() => {
      if (controller.read().status === "success" && nested === undefined) {
        nested = controller.beginRead(SCOPE, refreshTarget(SCOPE));
      }
    });

    controller.completeRead(first, success([kind()]), {
      currentScope: SCOPE, selectedAnalysisKindRef: null, allowSelectionChange: true
    });

    expect(nested && controller.ownsRead(nested, SCOPE)).toBe(true);
    expect(nested && controller.completeRead(nested, success([kind()]), {
      currentScope: SCOPE, selectedAnalysisKindRef: null, allowSelectionChange: true
    })).toBeDefined();
  });

  it("does not carry refresh recency into another Project scope", () => {
    const controller = createAnalysisKindController({
      status: "success",
      ...SCOPE,
      httpStatus: 200,
      analysisKinds: [kind()],
      cursorHistory: [],
      nextCursor: null,
      lastRefreshedAt: REFRESHED_AT
    });
    const otherScope = { ...SCOPE, projectRef: projectRef("project:other") };

    controller.beginRead(otherScope, refreshTarget(otherScope));

    expect(controller.read()).not.toHaveProperty("lastRefreshedAt");
  });

  it("owns exact attempts and recommends only an initial sole kind", () => {
    const controller = createAnalysisKindController(undefined, () => REFRESHED_AT);
    let notifications = 0;
    controller.subscribe(() => notifications++);
    const attempt = controller.beginRead(SCOPE, refreshTarget(SCOPE));
    expect(Object.keys(attempt!)).toEqual([
      "allowSoleAutomaticSelection",
      "kind",
      "running"
    ]);
    expect(attempt?.allowSoleAutomaticSelection).toBe(true);
    expect(controller.ownsRead(attempt!, SCOPE)).toBe(true);
    const settlement = controller.completeRead(
      attempt!,
      success([kind()]),
      {
        currentScope: SCOPE,
        selectedAnalysisKindRef: null,
        allowSelectionChange: true
      }
    );
    expect(settlement?.selectionRecommendation).toEqual({
      previous: null,
      next: KIND,
      reason: "sole-complete-directory"
    });
    expect(notifications).toBe(2);
    expect(controller.read()).toMatchObject({ lastRefreshedAt: REFRESHED_AT });
    expect(controller.ownsRead(attempt!, SCOPE)).toBe(false);
  });

  it("preserves pagination and does not auto-select on refresh or continuation", () => {
    const controller = createAnalysisKindController();
    const first = controller.beginRead(SCOPE, refreshTarget(SCOPE))!;
    controller.completeRead(first, success([kind()], CURSOR), {
      currentScope: SCOPE,
      selectedAnalysisKindRef: null,
      allowSelectionChange: true
    });
    const continuation = controller.beginRead(SCOPE, {
      kind: "continuation",
      scope: SCOPE,
      cursor: CURSOR,
      consumedCursors: []
    })!;
    expect(continuation.running.cursorHistory).toEqual([]);
    const settled = controller.completeRead(
      continuation,
      success([kind(OTHER_KIND, "Other")]),
      {
        currentScope: SCOPE,
        selectedAnalysisKindRef: null,
        allowSelectionChange: true
      }
    );
    expect(settled?.selectionRecommendation).toBeNull();
    expect(controller.read()).toMatchObject({
      status: "success",
      analysisKinds: [kind(), kind(OTHER_KIND, "Other")],
      cursorHistory: [CURSOR]
    });
  });

  it("recommends clearing a missing selection, never replacing it", () => {
    const controller = createAnalysisKindController();
    const attempt = controller.beginRead(SCOPE, refreshTarget(SCOPE))!;
    expect(controller.completeRead(attempt, success([kind(OTHER_KIND, "Other")]), {
      currentScope: SCOPE,
      selectedAnalysisKindRef: KIND,
      allowSelectionChange: true
    })?.selectionRecommendation).toEqual({
      previous: KIND,
      next: null,
      reason: "missing-from-complete-directory"
    });
  });

  it("invalidates ownership on scope drift and stale settlement is inert", () => {
    const controller = createAnalysisKindController();
    let notifications = 0;
    controller.subscribe(() => notifications++);
    const attempt = controller.beginRead(SCOPE, refreshTarget(SCOPE))!;
    const before = notifications;
    expect(controller.ownsRead(attempt, { ...SCOPE, projectRef: projectRef("project:other") })).toBe(false);
    expect(controller.completeRead(attempt, success([kind()]), {
      currentScope: { ...SCOPE, projectRef: projectRef("project:other") },
      selectedAnalysisKindRef: null,
      allowSelectionChange: true
    })).toBeUndefined();
    expect(notifications).toBe(before);
  });

  it("projects only current-scope directory selections and hides generic mutation", () => {
    const controller = createAnalysisKindController();
    const attempt = controller.beginRead(SCOPE, refreshTarget(SCOPE))!;
    controller.completeRead(attempt, success([kind()]), {
      currentScope: SCOPE,
      selectedAnalysisKindRef: null,
      allowSelectionChange: false
    });
    expect(controller.selectionTarget(SCOPE, KIND)).toBeDefined();
    expect(controller.selectionTarget(SCOPE, null)).toEqual({
      scope: SCOPE,
      selection: null
    });
    expect(controller.selectionTarget(SCOPE, analysisKindRef("missing"))).toBeUndefined();
    for (const drifted of [
      { ...SCOPE, apiOrigin: "https://other.example.test" },
      { ...SCOPE, credentialRevision: 2 },
      { ...SCOPE, principalRef: principalRef("principal:other") },
      { ...SCOPE, projectRef: projectRef("project:other") }
    ]) {
      expect(controller.selectionTarget(drifted, KIND)).toBeUndefined();
    }
    const refresh = controller.beginRead(SCOPE, refreshTarget(SCOPE))!;
    controller.completeRead(refresh, success([kind(OTHER_KIND)]), {
      currentScope: SCOPE,
      selectedAnalysisKindRef: KIND,
      allowSelectionChange: false
    });
    expect(controller.selectionTarget(SCOPE, KIND)).toBeUndefined();
    expect("publish" in controller).toBe(false);
    expect("revise" in controller).toBe(false);
  });

  it("rejects raw selections when discovery evidence cannot admit them", () => {
    for (const initial of [
      { status: "idle" as const },
      {
        status: "malformed-success" as const,
        ...SCOPE,
        httpStatus: 200,
        title: "Malformed response",
        analysisKinds: [kind()],
        cursorHistory: [],
        message: "Malformed."
      },
      {
        status: "aggregation-conflict" as const,
        ...SCOPE,
        httpStatus: 200,
        title: "Aggregation conflict",
        analysisKinds: [kind()],
        cursorHistory: [],
        message: "Conflict."
      }
    ]) {
      const controller = createAnalysisKindController(initial);
      expect(controller.selectionTarget(SCOPE, KIND)).toBeUndefined();
      expect(controller.selectionTarget(SCOPE, null)).toBeUndefined();
    }
  });

  it("resets idempotently", () => {
    const controller = createAnalysisKindController();
    let notifications = 0;
    controller.subscribe(() => notifications++);
    controller.reset();
    expect(notifications).toBe(0);
    const attempt = controller.beginRead(SCOPE, refreshTarget(SCOPE))!;
    controller.completeRead(attempt, success([]), {
      currentScope: SCOPE,
      selectedAnalysisKindRef: null,
      allowSelectionChange: true
    });
    const before = notifications;
    controller.reset();
    controller.reset();
    expect(notifications).toBe(before + 1);
  });

  it("makes a reset and a newer refresh stale without extra settlement notifications", () => {
    const controller = createAnalysisKindController();
    let notifications = 0;
    controller.subscribe(() => notifications++);
    const first = controller.beginRead(SCOPE, refreshTarget(SCOPE))!;
    controller.reset();
    const second = controller.beginRead(SCOPE, refreshTarget(SCOPE))!;
    const before = notifications;
    expect(controller.completeRead(first, success([kind()]), {
      currentScope: SCOPE,
      selectedAnalysisKindRef: null,
      allowSelectionChange: true
    })).toBeUndefined();
    expect(notifications).toBe(before);
    expect(controller.completeRead(second, success([kind()]), {
      currentScope: SCOPE,
      selectedAnalysisKindRef: null,
      allowSelectionChange: true
    })).toBeDefined();
  });

  it("ignores a malformed stale attempt before deriving its scope", () => {
    const controller = createAnalysisKindController();
    controller.beginRead(SCOPE, refreshTarget(SCOPE));
    const stale = {
      allowSoleAutomaticSelection: false,
      running: { status: "running" }
    } as unknown as AnalysisKindReadAttempt;
    expect(controller.ownsRead(stale, SCOPE)).toBe(false);
    expect(controller.completeRead(stale, success([]), {
      currentScope: SCOPE,
      selectedAnalysisKindRef: null,
      allowSelectionChange: true
    })).toBeUndefined();
  });
});

it("retains the accepted Analysis kind array on an equal refresh", () => {
  const accepted = [kind()];
  const controller = createAnalysisKindController({ status: "success", ...SCOPE, httpStatus: 200,
    analysisKinds: accepted, cursorHistory: [], nextCursor: null });
  const attempt = controller.beginRead(SCOPE, refreshTarget(SCOPE))!;
  expect(attempt.running.analysisKinds).toBe(accepted);
  controller.completeRead(attempt, success([{ ...accepted[0]! }]), {
    currentScope: SCOPE, selectedAnalysisKindRef: KIND, allowSelectionChange: false });
  const state = controller.read();
  if (state.status === "idle") throw new Error("Expected accepted kinds.");
  expect(state.analysisKinds).toBe(accepted);
});
