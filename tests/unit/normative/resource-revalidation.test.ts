import { expect, it, vi } from "vitest";
import { createResourcePageRevalidation, executeResourcePageRevalidation, reconcileResourceRecords } from "../../../src/features/workspace/resource-revalidation";

it("reuses unchanged content while independently refreshing pagination capability", () => {
  const accepted = [{ id: "a", value: 1 }, { id: "b", value: 2 }];
  const read = createResourcePageRevalidation(2, (item: (typeof accepted)[number]) => item.id);
  expect(read.accept({ items: [{ ...accepted[0]! }], nextCursor: "new-page-two" })).toEqual({ kind: "continue", cursor: "new-page-two" });
  const complete = read.accept({ items: [{ ...accepted[1]! }], nextCursor: "new-page-three" });
  expect(complete.kind).toBe("complete");
  if (complete.kind !== "complete") throw new Error("Expected complete revalidation.");
  expect(reconcileResourceRecords(accepted, complete.page.items, item => item.id)).toBe(accepted);
  expect(complete.page.cursorHistory).toEqual(["new-page-two"]);
  expect(complete.page.nextCursor).toBe("new-page-three");
});
it("retains equal record objects when another record changes", () => {
  const accepted = [{ id: "a", value: 1 }, { id: "b", value: 2 }];
  const next = reconcileResourceRecords(accepted, [{ id: "a", value: 1 }, { id: "b", value: 3 }], item => item.id);
  expect(next[0]).toBe(accepted[0]); expect(next[1]).not.toBe(accepted[1]);
});
it("bounds even empty page chains by the previously loaded page count", () => {
  const read = createResourcePageRevalidation(2, (item: { id: string }) => item.id);
  expect(read.accept({ items: [], nextCursor: "a" }).kind).toBe("continue");
  expect(read.accept({ items: [], nextCursor: "b" }).kind).toBe("complete");
});
it("rejects repeated records and cursor cycles before publishing a candidate", () => {
  const read = createResourcePageRevalidation(2, (item: { id: string }) => item.id);
  read.accept({ items: [{ id: "a" }], nextCursor: "page-two" });
  expect(read.accept({ items: [{ id: "a" }], nextCursor: null }).kind).toBe("rejected");
});
it("awaits request finalization and checks ownership before reading another page", async () => {
  const events: string[] = []; let owned = true;
  const execute = vi.fn(async (cursor: string | undefined, next: (cursor: string) => void) => {
    events.push(cursor ?? "first"); next("second"); await Promise.resolve(); events.push("evidence"); owned = false;
  });
  await executeResourcePageRevalidation(undefined, () => owned, execute);
  expect(events).toEqual(["first", "evidence"]); expect(execute).toHaveBeenCalledOnce();
});

it("does not allocate a request after the admitted read has already been superseded", async () => {
  const execute = vi.fn(async () => {});
  await executeResourcePageRevalidation(undefined, () => false, execute);
  expect(execute).not.toHaveBeenCalled();
});

it("retains loaded row coverage when the server returns smaller pages", () => {
  const read = createResourcePageRevalidation(2, (item: { id: string }) => item.id, 4);
  for (const id of ["a", "b", "c"]) {
    expect(read.accept({ items: [{ id }], nextCursor: id }).kind).toBe("continue");
  }
  const result = read.accept({ items: [{ id: "d" }], nextCursor: "d" });
  expect(result.kind).toBe("complete");
});
it("rejects unbounded empty pagination without replacing accepted content", () => {
  const read = createResourcePageRevalidation(2, (item: { id: string }) => item.id, 1);
  expect(read.accept({ items: [], nextCursor: "a" }).kind).toBe("continue");
  expect(read.accept({ items: [], nextCursor: "b" }).kind).toBe("continue");
  expect(read.accept({ items: [], nextCursor: "c" })).toEqual({
    kind: "rejected",
    rejection: { cause: "aggregation-conflict", responseStatus: 200,
      message: "We couldn’t finish refreshing the list. The previous list is still shown. Try refreshing again." }
  });
});
