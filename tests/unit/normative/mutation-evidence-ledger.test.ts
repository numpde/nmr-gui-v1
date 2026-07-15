import { describe, expect, it } from "vitest";

import {
  discardMutationTrace,
  publishMutationTrace,
  reviseMutationTrace,
  unpinMutationTrace,
  type MutationEvidenceLedger
} from "../../../src/features/workspace/mutation-evidence-ledger";

type Owner = "create" | "cancel";
type Snapshot = { owner: Owner; outcome: string };
type Ledger = MutationEvidenceLedger<Owner, Snapshot>;

const initial: Snapshot = { owner: "create", outcome: "pending" };
const retry: Snapshot = { owner: "create", outcome: "retry-pending" };

describe("mutation evidence ledger", () => {
  it("keeps the original uncertainty beside the latest retry", () => {
    const anchored = publishMutationTrace<Owner, Snapshot>(
      {},
      initial,
      1,
      "initial"
    );
    const retried = publishMutationTrace(anchored, retry, 2, "retry");

    expect(retried.create).toEqual({
      unresolved: { snapshot: initial, mutationRunId: 1 },
      latest: { snapshot: retry, mutationRunId: 2 }
    });
    expect(() => publishMutationTrace<Owner, Snapshot>(
      {},
      retry,
      2,
      "retry"
    )).toThrow("no unresolved evidence anchor");
  });

  it("revises only the trace owned by the matching run", () => {
    const anchored = publishMutationTrace<Owner, Snapshot>(
      {},
      initial,
      1,
      "initial"
    );
    const retried = publishMutationTrace(anchored, retry, 2, "retry");
    const revised = reviseMutationTrace(
      retried,
      "create",
      2,
      (snapshot) => ({ ...snapshot, outcome: "retry-stopped" })
    );

    expect(revised.create?.unresolved?.snapshot).toBe(initial);
    expect(revised.create?.latest.snapshot.outcome).toBe("retry-stopped");
    expect(reviseMutationTrace(
      revised,
      "create",
      99,
      (snapshot) => snapshot
    )).toBe(revised);
  });

  it("removes uncertainty without deleting the latest forensic trace", () => {
    const anchored = publishMutationTrace<Owner, Snapshot>(
      {},
      initial,
      1,
      "initial"
    );
    const unpinned = unpinMutationTrace(anchored, "create");

    expect(unpinned.create).toEqual({
      latest: { snapshot: initial, mutationRunId: 1 }
    });
  });

  it("records definitive resolution as latest without an unresolved anchor", () => {
    const anchored = publishMutationTrace<Owner, Snapshot>(
      {},
      initial,
      1,
      "initial"
    );
    const resolved = publishMutationTrace(
      anchored,
      { owner: "create", outcome: "committed" },
      2,
      "resolved"
    );

    expect(resolved.create).toEqual({
      latest: {
        snapshot: { owner: "create", outcome: "committed" },
        mutationRunId: 2
      }
    });
  });

  it("discards only the selected mutation owner", () => {
    let ledger: Ledger = publishMutationTrace<Owner, Snapshot>(
      {},
      initial,
      1,
      "initial"
    );
    ledger = publishMutationTrace<Owner, Snapshot>(
      ledger,
      { owner: "cancel", outcome: "pending" },
      2,
      "initial"
    );

    const discarded = discardMutationTrace<Owner, Snapshot>(ledger, "create");
    expect(discarded.create).toBeUndefined();
    expect(discarded.cancel).toBeDefined();
  });
});
