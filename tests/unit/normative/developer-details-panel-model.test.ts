import { describe, expect, it } from "vitest";
import { developerRequestSnapshot, type DeveloperSnapshot } from "../../../src/features/workspace/developer-request-evidence";
import { developerDetailsPanelModel } from "../../../src/features/workspace/developer-details-panel-model";
import type { DeveloperRequestHistoryEntry } from "../../../src/diagnostics/developer-request-ledger";

function entry(requestRunId: number): DeveloperRequestHistoryEntry<DeveloperSnapshot<"job-list">> {
  return {
    requestRunId,
    owner: "job-list",
    startedAt: `2026-08-0${requestRunId}T00:00:00Z`,
    snapshot: developerRequestSnapshot({
      owner: "job-list",
      method: "GET",
      url: `https://api.example.test/jobs/${requestRunId}`,
      headers: {},
      secrets: []
    })
  };
}

function frozenGraph(value: unknown, seen = new Set<object>()) {
  if (value === null || typeof value !== "object" || seen.has(value)) return;
  seen.add(value);
  expect(Object.isFrozen(value)).toBe(true);
  for (const child of Object.values(value)) frozenGraph(child, seen);
}

describe("developerDetailsPanelModel", () => {
  it("projects empty history with exact copy", () => {
    const model = developerDetailsPanelModel({ history: [] });
    expect(model.latest).toEqual({
      startedAt: null,
      text: "No signed request details are retained in this tab."
    });
    expect(model.historyEmptyMessage).toBe("No signed request attempts are retained.");
    frozenGraph(model);
  });

  it("projects latest and earlier entries without retaining ledger objects", () => {
    const source = [entry(2), entry(1)];
    const model = developerDetailsPanelModel({ history: source });
    expect(model.retainedCount).toBe(2);
    expect(model.latest.startedAt).toBe(source[0]!.startedAt);
    expect(model.earlier[0]!.requestRunId).toBe(1);
    expect(model.earlier[0]).not.toBe(source[1]);
    frozenGraph(model);
  });
});
