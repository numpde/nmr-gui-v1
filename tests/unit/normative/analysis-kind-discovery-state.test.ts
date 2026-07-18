import { describe, expect, it } from "vitest";

import { requireAnalysisKindRef } from "../../../src/api/analysis-kind-ref";
import { ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID } from "../../../src/api/contract";
import { requireProjectRef } from "../../../src/api/project-ref";
import {
  admitAnalysisKindSelection,
  analysisKindDiscoveryUpdateFromResult,
  analysisKindItemsForScope,
  analysisKindSelectionTarget,
  type AnalysisKindDiscoveryState
} from "../../../src/features/workspace/analysis-kind-discovery-state";
import type { ProjectRequestScope } from "../../../src/features/workspace/project-request-scope";
import { testAnalysisKindListCursor } from "../helpers/list-cursor-token";

const SCOPE = {
  apiOrigin: "https://api.example.test",
  credentialRevision: 1,
  principalRef: "principal:owner",
  projectRef: requireProjectRef("test Project", "project:alpha")
} satisfies ProjectRequestScope;
const analysisKindRef = (value: string) =>
  requireAnalysisKindRef("test AnalysisKindRef", value);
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
    expect(analysisKindSelectionTarget(state(), KNOWN)).toEqual({
      scope: SCOPE,
      selection: KNOWN
    });
    expect(analysisKindSelectionTarget(state(), null)).toEqual({
      scope: SCOPE,
      selection: null
    });
    expect(analysisKindSelectionTarget(
      state(),
      analysisKindRef("missing")
    )).toBeUndefined();
  });

  it("rejects selection removed from live evidence", () => {
    const target = analysisKindSelectionTarget(state(), KNOWN)!;
    expect(analysisKindItemsForScope(state(), SCOPE)).toEqual(
      state().analysisKinds
    );
    expect(admitAnalysisKindSelection(state(), SCOPE, target)).toEqual(target);
    expect(admitAnalysisKindSelection({
      ...state(),
      analysisKinds: []
    }, SCOPE, target)).toBeUndefined();
    expect(analysisKindItemsForScope(state(), {
      ...SCOPE,
      projectRef: requireProjectRef("other Project", "project:other")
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
    expect(analysisKindSelectionTarget(update.state, KNOWN)).toBeUndefined();
  });

  it("does not issue selection authority from malformed retained evidence", () => {
    expect(analysisKindSelectionTarget({
      status: "malformed-success",
      ...SCOPE,
      httpStatus: 200,
      title: "Project mismatch",
      analysisKinds: state().analysisKinds,
      cursorHistory: []
    }, KNOWN)).toBeUndefined();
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
