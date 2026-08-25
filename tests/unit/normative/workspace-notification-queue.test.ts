import { describe, expect, it } from "vitest";

import {
  dismissWorkspaceNotification,
  enqueueWorkspaceNotification,
  type WorkspaceNotification
} from "../../../src/features/workspace/workspace-notification-queue";

describe("workspace notification queue", () => {
  it("reports in order and dismisses one report", () => {
    const first = {
      id: "first", message: "First.", tone: "success" as const
    };
    const second = {
      id: "second", message: "Second.", tone: "success" as const
    };
    const queue = enqueueWorkspaceNotification(
      enqueueWorkspaceNotification([], first),
      second
    );

    expect(queue).toEqual([first, second]);
    expect(dismissWorkspaceNotification(queue, "missing")).toBe(queue);
    expect(dismissWorkspaceNotification(queue, second.id)).toEqual([first]);
    expect(dismissWorkspaceNotification(queue, first.id)).toEqual([second]);
  });

  it("limits transient reports without discarding persistent errors", () => {
    const reports = ["one", "two", "three", "four", "five"].reduce(
      (queue, id) => enqueueWorkspaceNotification(queue, {
        id,
        message: `${id}.`,
        tone: "success"
      }),
      [] as readonly WorkspaceNotification[]
    );
    expect(reports.map(({ id }) => id)).toEqual([
      "two", "three", "four", "five"
    ]);

    const errors = ["a", "b", "c", "d", "e"].reduce(
      (queue, id) => enqueueWorkspaceNotification(queue, {
        id,
        message: `${id}.`,
        tone: "error"
      }),
      [] as readonly WorkspaceNotification[]
    );
    expect(errors.map(({ id }) => id)).toEqual(["a", "b", "c", "d", "e"]);

    const withSuccess = enqueueWorkspaceNotification(errors, {
      id: "success",
      message: "Success.",
      tone: "success"
    });
    const newerSuccess = enqueueWorkspaceNotification(withSuccess, {
      id: "newer-success",
      message: "Newer success.",
      tone: "success"
    });
    expect(newerSuccess.map(({ id }) => id)).toEqual([
      "a", "b", "c", "d", "e", "newer-success"
    ]);
  });
});
