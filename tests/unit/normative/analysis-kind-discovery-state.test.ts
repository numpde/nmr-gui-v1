import { analysisKindRef, principalRef, projectRef } from "../helpers/public-api-refs";
import { describe, expect, it } from "vitest";

import {
  ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID
} from "../../../src/api/analysis-kind-list";
import {
  analysisKindDiscoveryUpdateFromResult,
  analysisKindItemsForScope,
  scopedAnalysisKindSelectionTarget,
  type AnalysisKindDiscoveryState
} from "../../../src/features/workspace/analysis-kind-discovery-state";
import type { ProjectRequestScope } from "../../../src/features/workspace/project-request-scope";
import { testAnalysisKindListCursor } from "../helpers/list-cursor-token";

const SCOPE = {
  apiOrigin: "https://api.example.test",
  credentialRevision: 1,
  principalRef: principalRef("principal:owner"),
  projectRef: projectRef("project:alpha")
} satisfies ProjectRequestScope;
const KNOWN = analysisKindRef("known");

type AnalysisKindSuccessState = Extract<
  AnalysisKindDiscoveryState,
  { status: "success" }
>;

function state(): AnalysisKindSuccessState {
  return {
    status: "success",
    ...SCOPE,
    httpStatus: 200,
    analysisKinds: [{ analysisKindRef: KNOWN, name: "Known" }],
    cursorHistory: [],
    nextCursor: null
  };
}

describe("AnalysisKind selection authority", () => {
  it("issues known membership and scoped clearing", () => {
    expect(scopedAnalysisKindSelectionTarget(state(), SCOPE, KNOWN)).toEqual({
      scope: SCOPE,
      selection: KNOWN
    });
    expect(scopedAnalysisKindSelectionTarget(state(), SCOPE, null)).toEqual({
      scope: SCOPE,
      selection: null
    });
    expect(scopedAnalysisKindSelectionTarget(
      state(),
      SCOPE,
      analysisKindRef("missing")
    )).toBeUndefined();
    expect(scopedAnalysisKindSelectionTarget(state(), {
      ...SCOPE,
      projectRef: projectRef("project:other")
    }, KNOWN)).toBeUndefined();
  });

  it("rejects selection removed from live evidence", () => {
    expect(analysisKindItemsForScope(state(), SCOPE)).toEqual(
      state().analysisKinds
    );
    expect(scopedAnalysisKindSelectionTarget(state(), SCOPE, KNOWN)).toEqual({
      scope: SCOPE,
      selection: KNOWN
    });
    expect(scopedAnalysisKindSelectionTarget({
      ...state(),
      analysisKinds: []
    }, SCOPE, KNOWN)).toBeUndefined();
    expect(analysisKindItemsForScope(state(), {
      ...SCOPE,
      projectRef: projectRef("project:other")
    })).toEqual([]);
  });

  it("rejects conflicting retained metadata", () => {
    const cursor = testAnalysisKindListCursor("page_two");
    const update = analysisKindDiscoveryUpdateFromResult({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID,
        projectRef: SCOPE.projectRef,
        analysisKinds: [{ analysisKindRef: KNOWN, name: "Changed" }],
        nextCursor: null
      }
    }, SCOPE, state().analysisKinds, [], cursor);
    expect(update.state.status).toBe("aggregation-conflict");
    expect(update.state).toMatchObject({ retryCursor: cursor });
    expect(update.rejection?.cause).toBe("aggregation-conflict");
    expect(scopedAnalysisKindSelectionTarget(
      update.state,
      SCOPE,
      KNOWN
    )).toBeUndefined();
  });

  it("does not issue selection authority from malformed retained evidence", () => {
    expect(scopedAnalysisKindSelectionTarget({
      status: "malformed-success",
      ...SCOPE,
      httpStatus: 200,
      title: "Project mismatch",
      analysisKinds: state().analysisKinds,
      cursorHistory: []
    }, SCOPE, KNOWN)).toBeUndefined();
  });

  it("rejects a cursor already present in the consumed lineage", () => {
    const first = testAnalysisKindListCursor("page_one");
    const second = testAnalysisKindListCursor("page_two");
    const update = analysisKindDiscoveryUpdateFromResult({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID,
        projectRef: SCOPE.projectRef,
        analysisKinds: [],
        nextCursor: first
      }
    }, SCOPE, state().analysisKinds, [first], second);
    expect(update.state.status).toBe("malformed-success");
    expect(update.rejection?.cause).toBe("malformed-response");
  });
});
