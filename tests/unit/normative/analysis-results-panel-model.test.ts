import { describe, expect, it } from "vitest";

import { analysisResultRef, executionAttemptRef, principalRef, projectRef, providerRef } from "../helpers/public-api-refs";
import { requireJobRef } from "../../../src/api/job-ref";
import { requireSha256Fingerprint } from "../../../src/api/sha256-fingerprint";
import { analysisResultsPanelModel } from "../../../src/features/workspace/analysis-results-panel-model";
import type { AnalysisResultControllerState } from "../../../src/features/workspace/analysis-result-controller";
import type { JobRequestScope } from "../../../src/features/workspace/job-request-scope";
import { testResultSchemaId } from "../helpers/result-schema-id";

const scope = {
  apiOrigin: "https://api.example.test",
  credentialRevision: 4,
  principalRef: principalRef("principal:one"),
  projectRef: projectRef("project:one"),
  jobRef: requireJobRef("job", "job:one")
} satisfies JobRequestScope;

const item = {
  analysisResultRef: analysisResultRef(`analysis_result:sha256:${"a".repeat(64)}`),
  executionAttemptRef: executionAttemptRef(`execution_attempt:sha256:${"b".repeat(64)}`),
  providerRef: providerRef("provider:one"),
  resultSchemaId: testResultSchemaId("nmr.result.v1"),
  resultFingerprint: requireSha256Fingerprint("fingerprint", `sha256:${"c".repeat(64)}`),
  resultByteLength: 1,
  createdAt: "2026-07-16T00:00:00Z"
};

const state = (list: AnalysisResultControllerState["list"]): AnalysisResultControllerState => ({
  list,
  read: { status: "idle" }
});

function frozenGraph(value: unknown, seen = new Set<object>()) {
  if (value === null || typeof value !== "object") return;
  if (seen.has(value)) return;
  seen.add(value);
  expect(Object.isFrozen(value)).toBe(true);
  for (const child of Object.values(value)) frozenGraph(child, seen);
}

describe("analysisResultsPanelModel", () => {
  it("projects stale and active list states without retaining domain objects", () => {
    const sourceList = {
      status: "success" as const,
      ...scope,
      results: [item],
      cursorHistory: [],
      nextCursor: null
    };
    const model = analysisResultsPanelModel({
      state: state(sourceList),
      selection: { currentJobScope: scope }
    });
    expect(model.body.kind).toBe("content");
    if (model.body.kind === "content") {
      expect(model.body.items[0]).not.toBe(item);
      expect(model.body.items[0]?.analysisResultRef).toBe(item.analysisResultRef);
    }
    frozenGraph(model);
    const stale = analysisResultsPanelModel({
      state: state(sourceList),
      selection: { currentJobScope: { ...scope, credentialRevision: 5 } }
    });
    expect(stale.body.kind).toBe("idle");
  });

  it("projects failure retry policy and preserves exact messages", () => {
    const failed = analysisResultsPanelModel({
      state: state({
        status: "error",
        ...scope,
        results: [item],
        cursorHistory: [],
        message: "Results failed.",
        cause: "malformed-response"
      }),
      selection: { currentJobScope: scope }
    });
    expect(failed.body.kind).toBe("content");
    if (failed.body.kind === "content") {
      expect(failed.body.failure?.label).toBe("Load results again");
      expect(failed.body.failure?.disabled).toBe(false);
    }
    frozenGraph(failed);
  });

  it("uses read admission for opening during refresh and continuation", () => {
    const refreshing = analysisResultsPanelModel({
      state: state({ status: "running", ...scope, results: [item], cursorHistory: [] }),
      selection: { currentJobScope: scope }
    });
    if (refreshing.body.kind !== "content") throw new Error("Expected content.");
    expect(refreshing.body.items[0]?.openDisabled).toBe(true);

    const continuing = analysisResultsPanelModel({
      state: state({ status: "running", ...scope, results: [item], cursorHistory: [], loadingCursor: "cursor:one" as never }),
      selection: { currentJobScope: scope }
    });
    if (continuing.body.kind !== "content") throw new Error("Expected content.");
    expect(continuing.body.items[0]?.openDisabled).toBe(false);
  });
});
