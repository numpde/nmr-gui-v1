import { describe, expect, it } from "vitest";

import { ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID } from "../../../src/api/contract";
import type { AnalysisKindListItem } from "../../../src/api/analysis-kind-list";
import {
  createAnalysisKindController
} from "../../../src/features/workspace/analysis-kind-controller";
import type { ProjectRequestScope } from "../../../src/features/workspace/project-request-scope";
import { refreshTarget } from "../../../src/features/workspace/page-target";
import { analysisKindSelectionTarget } from "../../../src/features/workspace/analysis-kind-discovery-state";
import { analysisKindRef, projectRef } from "../helpers/public-api-refs";
import { testAnalysisKindListCursor } from "../helpers/list-cursor-token";

const SCOPE = {
  apiOrigin: "https://api.example.test",
  credentialRevision: 1,
  principalRef: "principal:owner",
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
  it("owns exact attempts and recommends only an initial sole kind", () => {
    const controller = createAnalysisKindController();
    let notifications = 0;
    controller.subscribe(() => notifications++);
    const attempt = controller.beginRead(SCOPE, refreshTarget(SCOPE));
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
    expect(continuation.cursorHistory).toEqual([]);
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

  it("admits only current-scope directory selections and hides generic mutation", () => {
    const controller = createAnalysisKindController();
    const attempt = controller.beginRead(SCOPE, refreshTarget(SCOPE))!;
    controller.completeRead(attempt, success([kind()]), {
      currentScope: SCOPE,
      selectedAnalysisKindRef: null,
      allowSelectionChange: false
    });
    const candidate = analysisKindSelectionTarget(controller.read(), KIND)!;
    expect(controller.admitSelection(SCOPE, candidate)).toEqual(candidate);
    expect(controller.admitSelection({ ...SCOPE, credentialRevision: 2 }, candidate)).toBeUndefined();
    expect("publish" in controller).toBe(false);
    expect("revise" in controller).toBe(false);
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
});
