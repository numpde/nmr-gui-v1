import { describe, expect, it } from "vitest";

import {
  dismissNotification,
  enqueueNotification,
  type Notification
} from "../../../src/ui/notification-queue";

describe("workspace notification queue", () => {
  it("reports in order and dismisses one report", () => {
    const first = {
      id: "first", message: "First.", tone: "success" as const
    };
    const second = {
      id: "second", message: "Second.", tone: "success" as const
    };
    const queue = enqueueNotification(
      enqueueNotification([], first),
      second
    );

    expect(queue).toEqual([first, second]);
    expect(dismissNotification(queue, "missing")).toBe(queue);
    expect(dismissNotification(queue, second.id)).toEqual([first]);
    expect(dismissNotification(queue, first.id)).toEqual([second]);
  });

  it("limits transient reports without discarding persistent errors", () => {
    const reports = ["one", "two", "three", "four", "five"].reduce(
      (queue, id) => enqueueNotification(queue, {
        id,
        message: `${id}.`,
        tone: "success"
      }),
      [] as readonly Notification[]
    );
    expect(reports.map(({ id }) => id)).toEqual([
      "two", "three", "four", "five"
    ]);

    const errors = ["a", "b", "c", "d", "e"].reduce(
      (queue, id) => enqueueNotification(queue, {
        id,
        message: `${id}.`,
        tone: "error"
      }),
      [] as readonly Notification[]
    );
    expect(errors.map(({ id }) => id)).toEqual(["a", "b", "c", "d", "e"]);

    const withSuccess = enqueueNotification(errors, {
      id: "success",
      message: "Success.",
      tone: "success"
    });
    const newerSuccess = enqueueNotification(withSuccess, {
      id: "newer-success",
      message: "Newer success.",
      tone: "success"
    });
    expect(newerSuccess.map(({ id }) => id)).toEqual([
      "a", "b", "c", "d", "e", "newer-success"
    ]);
  });
});


it("evicts the oldest transient info without discarding an error", () => {
  const error = { id: "error", message: "Failed.", tone: "error" as const };
  const info = { id: "info", message: "Changed.", tone: "info" as const };
  const queue = [error, info, ...["one", "two"].map(id => ({ id, message: id, tone: "success" as const }))];
  expect(enqueueNotification(queue, { id: "new", message: "Saved.", tone: "success" }))
    .toEqual([error, queue[2], queue[3], { id: "new", message: "Saved.", tone: "success" }]);
});
