// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  revealWorkspaceColumn
} from "../../../src/features/workspace/workspace-column-navigation";

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("workspace column navigation", () => {
  it.each([
    ["user-selected", "projects"],
    ["project-selected", "analyses"],
    ["analysis-selected", "providers"],
    ["job-selected", "job-details"],
    ["job-draft-opened", "job-details"],
    ["provider-selection-edit-started", "providers"]
  ] as const)("reveals the destination for %s", (intent, destination) => {
    const { viewport, scrollTo } = navigationFixture({
      destination,
      destinationRect: rect(360, 640),
      viewportRect: rect(40, 340)
    });

    revealWorkspaceColumn(viewport, intent);

    expect(scrollTo).toHaveBeenCalledWith({ left: 310, behavior: "auto" });
  });

  it("does not move a fitting destination that is already fully visible", () => {
    const fitting = navigationFixture({
      destination: "analyses",
      destinationRect: rect(80, 300),
      viewportRect: rect(40, 340)
    });
    revealWorkspaceColumn(fitting.viewport, "project-selected");
    expect(fitting.scrollTo).not.toHaveBeenCalled();

    const fractional = navigationFixture({
      destination: "analyses",
      destinationRect: rect(40, 340.5),
      viewportRect: rect(40, 340)
    });
    revealWorkspaceColumn(fractional.viewport, "project-selected");
    expect(fractional.scrollTo).not.toHaveBeenCalled();
  });

  it("shows the beginning of a destination that is wider than the viewport", () => {
    const hiddenBeginning = navigationFixture({
      destination: "job-details",
      destinationRect: rect(20, 420),
      viewportRect: rect(40, 340),
      scrollLeft: 500
    });
    revealWorkspaceColumn(hiddenBeginning.viewport, "job-selected");
    expect(hiddenBeginning.scrollTo).toHaveBeenCalledWith({
      left: 480,
      behavior: "auto"
    });

    const aligned = navigationFixture({
      destination: "job-details",
      destinationRect: rect(40, 440),
      viewportRect: rect(40, 340),
      scrollLeft: 480
    });
    revealWorkspaceColumn(aligned.viewport, "job-selected");
    expect(aligned.scrollTo).not.toHaveBeenCalled();
  });

  it("centers a fitting destination when moving in either direction", () => {
    const leftward = navigationFixture({
      destination: "providers",
      destinationRect: rect(-60, 220),
      viewportRect: rect(40, 340),
      scrollLeft: 500
    });

    revealWorkspaceColumn(leftward.viewport, "provider-selection-edit-started");

    expect(leftward.scrollTo).toHaveBeenCalledWith({
      left: 390,
      behavior: "auto"
    });
  });
});

function navigationFixture({
  destination,
  destinationRect,
  viewportRect,
  scrollLeft = 0
}: Readonly<{
  destination: string;
  destinationRect: DOMRect;
  viewportRect: DOMRect;
  scrollLeft?: number;
}>) {
  const viewport = document.createElement("main");
  const column = document.createElement("section");
  column.dataset.workspaceColumn = destination;
  viewport.append(column);
  document.body.append(viewport);
  Object.defineProperties(viewport, {
    clientWidth: { configurable: true, value: 300 },
    scrollWidth: { configurable: true, value: 2400 },
    scrollLeft: { configurable: true, value: scrollLeft, writable: true }
  });
  vi.spyOn(viewport, "getBoundingClientRect").mockReturnValue(viewportRect);
  vi.spyOn(column, "getBoundingClientRect").mockReturnValue(destinationRect);
  const scrollTo = vi.fn(({ left }: ScrollToOptions) => {
    if (left !== undefined) viewport.scrollLeft = left;
  });
  Object.defineProperty(viewport, "scrollTo", {
    configurable: true,
    value: scrollTo
  });
  return { viewport, scrollTo };
}

function rect(left: number, right: number): DOMRect {
  return {
    bottom: 800,
    height: 800,
    left,
    right,
    top: 0,
    width: right - left,
    x: left,
    y: 0,
    toJSON: () => ({})
  };
}
