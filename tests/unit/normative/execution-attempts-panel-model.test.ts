import { describe, expect, it } from "vitest";
import { executionAttemptRef, principalRef, projectRef, providerRef } from "../helpers/public-api-refs";
import { requireJobRef } from "../../../src/api/job-ref";
import { executionAttemptsPanelModel } from "../../../src/features/workspace/execution-attempts-panel-model";

const scope = {
  apiOrigin: "https://api.example.test",
  credentialRevision: 1,
  principalRef: principalRef("principal:one"),
  projectRef: projectRef("project:one"),
  jobRef: requireJobRef("job", "job:one")
};
const item = {
  executionAttemptRef: executionAttemptRef(`execution_attempt:sha256:${"1".repeat(64)}`),
  providerRef: providerRef("provider:one"),
  startedAt: "2026-07-16T00:00:00Z",
  updatedAt: "2026-07-16T00:01:00Z",
  state: "succeeded" as const,
  providerCondition: null
};

describe("executionAttemptsPanelModel", () => {
  it("projects a detached frozen success", () => {
    const source = {
      status: "success" as const,
      ...scope,
      attempts: [item],
      cursorHistory: [],
      nextCursor: null
    };
    const model = executionAttemptsPanelModel({
      state: source,
      selection: { currentJobScope: scope }
    });
    expect(model.body.kind).toBe("content");
    if (model.body.kind !== "content") throw new Error("Expected content.");
    expect(model.body.items[0]).not.toBe(item);
    expect(model.body.items[0]?.state).toBe("✅ Succeeded");
    expect(Object.isFrozen(model)).toBe(true);
    expect(Object.isFrozen(model.body)).toBe(true);
    expect(Object.isFrozen(model.body.items)).toBe(true);
    expect(Object.isFrozen(model.body.items[0])).toBe(true);
    expect(JSON.stringify(model)).not.toContain("cursorHistory");
  });

  it("projects identity conflict without exposing list evidence", () => {
    const model = executionAttemptsPanelModel({
      state: { status: "idle" },
      selection: { identityConflictJobRef: scope.jobRef }
    });
    expect(model.context.kind).toBe("identity-conflict");
    expect(model.body.kind).toBe("idle");
    expect(model.header.blocked).toBe(true);
  });

  it("keeps full-refresh recovery enabled for non-page failures", () => {
    for (const cause of [
      "malformed-response",
      "response-processing-failure",
      "aggregation-conflict"
    ] as const) {
      const model = executionAttemptsPanelModel({
        state: { status: "error", ...scope, attempts: [item], cursorHistory: [], cause, message: "Read failed." },
        selection: { currentJobScope: scope }
      });
      expect(model.body.kind).toBe("content");
      if (model.body.kind === "content") expect(model.body.failure?.disabled).toBe(false);
    }
  });

  it("projects provider evidence without interpreting the state sentence", () => {
    const model = executionAttemptsPanelModel({
      state: { status: "success", ...scope, attempts: [
        { ...item, state: "in_progress", providerCondition: null },
        { ...item, executionAttemptRef: executionAttemptRef(`execution_attempt:sha256:${"2".repeat(64)}`), state: "succeeded" }
      ], cursorHistory: [], nextCursor: null },
      selection: { currentJobScope: scope }
    });
    if (model.body.kind !== "content") throw new Error("Expected content.");
    expect(model.body.items[0]?.providerEvidence.kind).toBe("none-reported");
    expect(model.body.items[1]?.providerEvidence.kind).toBe("not-applicable");
  });

  it("projects expired Attempts without provider evidence", () => {
    const model = executionAttemptsPanelModel({
      state: {
        status: "success",
        ...scope,
        attempts: [{ ...item, state: "expired" }],
        cursorHistory: [],
        nextCursor: null
      },
      selection: { currentJobScope: scope }
    });
    if (model.body.kind !== "content") throw new Error("Expected content.");
    expect(model.body.items[0]?.state).toBe("Expired");
    expect(model.body.items[0]?.providerEvidence.kind).toBe("not-applicable");
  });
});
