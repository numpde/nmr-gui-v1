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

it("replaces requested help without accumulating panels or removing other outcomes", () => {
  const error: Notification = { id: "error", message: "Failed.", tone: "error" };
  const help: Notification = { id: "projects", kind: "help", help: { title: "About Projects", description: "Related jobs." }, tone: "info" };
  const repeated: Notification = { ...help, id: "projects-again" };
  const next: Notification = { id: "jobs", kind: "help", help: { title: "About Jobs", description: "Analysis input." }, tone: "info" };
  const queue = enqueueNotification([error, help], repeated);
  expect(queue).toEqual([error, repeated]);
  expect(enqueueNotification(queue, next)).toEqual([error, next]);
});

it("protects open help and errors from background reports and reference inspection", () => {
  const help: Notification = { id: "help", kind: "help", help: { title: "About Projects", description: "Related jobs." }, tone: "info" };
  const errors: readonly Notification[] = ["a", "b", "c"].map(id => ({ id, message: "Failed.", tone: "error" }));
  const retained = [help, ...errors];
  const queue = ["one", "two", "three", "four", "five"].reduce(
    (current, id) => enqueueNotification(current, { id, message: "Updated.", tone: "info" }),
    retained as readonly Notification[]
  );
  expect(queue).toEqual([...retained, { id: "five", message: "Updated.", tone: "info" }]);
  const reference: Notification = { id: "reference", kind: "reference", reference: { label: "Job reference", value: "job:exact" }, tone: "info" };
  expect(enqueueNotification(queue, reference)).toEqual([...retained, reference]);
  expect(dismissNotification(queue, help.id)).toEqual([...errors, { id: "five", message: "Updated.", tone: "info" }]);
});
