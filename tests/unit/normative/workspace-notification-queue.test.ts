import { describe, expect, it } from "vitest";

import {
  dismissWorkspaceNotification,
  enqueueWorkspaceNotification,
  type WorkspaceNotification
} from "../../../src/features/workspace/workspace-notification-queue";

describe("workspace notification queue", () => {
  it("reports in order and dismisses one report", () => {
    const first = {
      id: "first", topic: "first", message: "First.", tone: "success" as const
    };
    const second = {
      id: "second", topic: "second", message: "Second.", tone: "success" as const
    };
    const queue = enqueueWorkspaceNotification(
      enqueueWorkspaceNotification([], first),
      second
    );

    expect(queue).toEqual([first, second]);
    expect(dismissWorkspaceNotification(queue, second.id)).toBe(queue);
    expect(dismissWorkspaceNotification(queue, first.id)).toEqual([second]);
  });

  it("retains the active report and refreshes pending-topic recency", () => {
    const reports = ["one", "two", "three", "four", "five"].reduce(
      (queue, topic) => enqueueWorkspaceNotification(queue, {
        id: topic,
        topic,
        message: `${topic}.`,
        tone: "success"
      }),
      [] as readonly WorkspaceNotification[]
    );
    const refreshed = enqueueWorkspaceNotification(reports, {
      id: "three-again",
      topic: "three",
      message: "Three again.",
      tone: "success"
    });
    const overflowed = enqueueWorkspaceNotification(refreshed, {
      id: "six",
      topic: "six",
      message: "six.",
      tone: "success"
    });
    const refreshedActive = enqueueWorkspaceNotification(overflowed, {
      id: "one-again",
      topic: "one",
      message: "One again.",
      tone: "success"
    });

    expect(reports.map(({ topic }) => topic)).toEqual([
      "one", "three", "four", "five"
    ]);
    expect(refreshed.map(({ id }) => id)).toEqual([
      "one", "four", "five", "three-again"
    ]);
    expect(overflowed.map(({ id }) => id)).toEqual([
      "one", "five", "three-again", "six"
    ]);
    expect(refreshedActive.map(({ id }) => id)).toEqual([
      "one-again", "five", "three-again", "six"
    ]);
  });
});
