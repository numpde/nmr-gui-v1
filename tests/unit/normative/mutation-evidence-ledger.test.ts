import { describe, expect, it } from "vitest";

import {
  publishMutationRecord,
  reviseMutationRecord,
  unpinMutationRecord
} from "../../../src/features/workspace/mutation-evidence-ledger";

type Snapshot = { outcome: string };

const initial: Snapshot = { outcome: "pending" };
const retry: Snapshot = { outcome: "retry-pending" };

describe("mutation evidence record", () => {
  it("keeps the original uncertainty beside the latest retry", () => {
    const anchored = publishMutationRecord(
      undefined,
      initial,
      1,
      "initial"
    );
    const retried = publishMutationRecord(anchored, retry, 2, "retry");

    expect(retried).toEqual({
      unresolved: { snapshot: initial, mutationRunId: 1 },
      latest: { snapshot: retry, mutationRunId: 2 }
    });
    expect(Object.isFrozen(anchored)).toBe(true);
    expect(Object.isFrozen(anchored.latest)).toBe(true);
    expect(Object.isFrozen(retried)).toBe(true);
    expect(Object.isFrozen(retried.latest)).toBe(true);
    expect(() => publishMutationRecord(
      undefined,
      retry,
      2,
      "retry"
    )).toThrow("no unresolved evidence anchor");
  });

  it("revises only the trace owned by the matching run", () => {
    const anchored = publishMutationRecord(
      undefined,
      initial,
      1,
      "initial"
    );
    const retried = publishMutationRecord(anchored, retry, 2, "retry");
    const revised = reviseMutationRecord(
      retried,
      2,
      (snapshot) => ({ ...snapshot, outcome: "retry-stopped" })
    );

    expect(revised?.unresolved?.snapshot).toBe(initial);
    expect(revised?.latest.snapshot.outcome).toBe("retry-stopped");
    expect(reviseMutationRecord(
      revised,
      99,
      (snapshot) => snapshot
    )).toBe(revised);
  });

  it("revises one shared initial trace exactly once", () => {
    const anchored = publishMutationRecord(undefined, initial, 1, "initial");
    let revisions = 0;

    const revised = reviseMutationRecord(anchored, 1, (snapshot) => {
      revisions += 1;
      return { ...snapshot, outcome: `stopped-${revisions}` };
    });

    expect(revisions).toBe(1);
    expect(revised?.latest).toBe(revised?.unresolved);
    expect(revised?.latest.snapshot.outcome).toBe("stopped-1");
  });

  it("removes uncertainty without deleting the latest forensic trace", () => {
    const anchored = publishMutationRecord(
      undefined,
      initial,
      1,
      "initial"
    );
    const unpinned = unpinMutationRecord(anchored);

    expect(unpinned).toEqual({
      latest: { snapshot: initial, mutationRunId: 1 }
    });
  });

  it("records definitive resolution as latest without an unresolved anchor", () => {
    const anchored = publishMutationRecord(
      undefined,
      initial,
      1,
      "initial"
    );
    const resolved = publishMutationRecord(
      anchored,
      { outcome: "committed" },
      2,
      "resolved"
    );

    expect(resolved).toEqual({
      latest: {
        snapshot: { outcome: "committed" },
        mutationRunId: 2
      }
    });
  });
});
