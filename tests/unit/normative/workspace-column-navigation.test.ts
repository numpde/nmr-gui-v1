// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  workspaceColumnRevealTarget
} from "../../../src/features/workspace/workspace-column-navigation";

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("workspace column navigation", () => {
  it.each([
    ["right", 200, { left: 1100, right: 1420, width: 320 }, 620],
    ["left", 500, { left: -100, right: 220, width: 320 }, 400]
  ] as const)("reveals the nearest %s edge when several columns fit", (
    _edge,
    scrollLeft,
    destinationRect,
    expected
  ) => {
    expect(revealTarget({
      intent: "user-selected",
      destination: "projects",
      viewportWidth: 1000,
      scrollLeft,
      destinationRect
    })).toBe(expected);
  });

  it("centers a clipped column when the viewport can show only one", () => {
    expect(revealTarget({
      intent: "user-selected",
      destination: "projects",
      viewportWidth: 384,
      destinationRect: { left: 400, right: 720, width: 320 }
    })).toBe(368);
  });

  it("reveals the beginning of a column wider than the viewport", () => {
    expect(revealTarget({
      intent: "job-selected",
      destination: "job-details",
      viewportWidth: 384,
      destinationRect: { left: 400, right: 976, width: 576 }
    })).toBe(400);
  });

  it("does not move a fully visible destination", () => {
    expect(revealTarget({
      intent: "user-selected",
      destination: "projects",
      viewportWidth: 1000,
      destinationRect: { left: 200, right: 520, width: 320 }
    })).toBeNull();
  });

  it.each([
    {
      name: "fractional overflow within the fit tolerance",
      viewportWidth: 300,
      scrollLeft: 0,
      destinationRect: { left: 0, right: 300.5, width: 300.5 }
    },
    {
      name: "an oversized column already aligned to its leading edge",
      viewportWidth: 384,
      scrollLeft: 400,
      destinationRect: { left: 0, right: 576, width: 576 }
    }
  ])("does not move for $name", ({
    viewportWidth,
    scrollLeft,
    destinationRect
  }) => {
    expect(revealTarget({
      intent: "job-selected",
      destination: "job-details",
      viewportWidth,
      scrollLeft,
      destinationRect
    })).toBeNull();
  });

  it("centers a clipped column when moving left", () => {
    expect(revealTarget({
      intent: "provider-selection-edit-started",
      destination: "providers",
      viewportWidth: 300,
      scrollLeft: 500,
      destinationRect: { left: -100, right: 180, width: 280 }
    })).toBe(390);
  });
});

function revealTarget({
  intent,
  destination,
  viewportWidth,
  scrollLeft = 0,
  destinationRect
}: Readonly<{
  intent: Parameters<typeof workspaceColumnRevealTarget>[1];
  destination: string;
  viewportWidth: number;
  scrollLeft?: number;
  destinationRect: Pick<DOMRect, "left" | "right" | "width">;
}>): number | null {
  const viewport = document.createElement("main");
  const column = document.createElement("section");
  column.dataset.workspaceColumn = destination;
  viewport.append(column);
  document.body.append(viewport);
  Object.defineProperty(viewport, "clientWidth", { value: viewportWidth });
  Object.defineProperty(viewport, "scrollWidth", { value: 5000 });
  viewport.scrollLeft = scrollLeft;
  vi.spyOn(viewport, "getBoundingClientRect").mockReturnValue({
    left: 0
  } as DOMRect);
  vi.spyOn(column, "getBoundingClientRect").mockReturnValue(
    destinationRect as DOMRect
  );
  return workspaceColumnRevealTarget(viewport, intent);
}

it.each(["upload-selected", "upload-draft-opened"] as const)("reveals Upload details for %s", intent => {
  expect(revealTarget({ intent, destination: "upload-details", viewportWidth: 384,
    destinationRect: { left: 400, right: 720, width: 320 } })).toBe(368);
});
