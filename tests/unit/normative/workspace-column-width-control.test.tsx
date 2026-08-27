// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor
} from "@testing-library/react";
import { useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { WorkspaceColumnWidthControl } from "../../../src/features/workspace/WorkspaceColumnWidthControl";
import { principalRef } from "../helpers/public-api-refs";

const scope = {
  apiOrigin: "https://api.example.test",
  principalRef: principalRef("principal:user:width")
};

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("WorkspaceColumnWidthControl", () => {
  it("notifies the workspace when applying width without rerendering it", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const beforeWidthChange = vi.fn();
    const workspaceRenders = { count: 0 };
    const view = render(<WidthHarness
      workspaceRenders={workspaceRenders}
      beforeWidthChange={beforeWidthChange}
    />);
    const slider = screen.getByRole("slider", { name: "Column width" });
    const target = screen.getByRole("main", { name: "Width target" });

    expect(slider.getAttribute("aria-orientation")).toBe("horizontal");
    expect(slider.getAttribute("aria-valuemin")).toBe("16");
    expect(slider.getAttribute("aria-valuemax")).toBe("36");
    expect(slider.getAttribute("aria-valuenow")).toBe("20");
    expect(slider.getAttribute("aria-valuetext")).toBe("20 rem");
    expect(target.style.getPropertyValue("--column-workspace-column-width"))
      .toBe("20rem");

    fireEvent.wheel(slider, { deltaY: 1 });
    fireEvent.wheel(slider, { deltaY: 1 });
    await waitFor(() => {
      expect(slider.getAttribute("aria-valuenow")).toBe("24");
    });
    expect(target.style.getPropertyValue("--column-workspace-column-width"))
      .toBe("24rem");
    expect(beforeWidthChange).toHaveBeenCalledOnce();
    expect(workspaceRenders.count).toBe(1);
    expect(setItem).not.toHaveBeenCalled();

    fireEvent.keyDown(slider, { key: "End" });
    fireEvent.keyUp(slider, { key: "End" });
    expect(slider.getAttribute("aria-valuenow")).toBe("36");
    expect(target.style.getPropertyValue("--column-workspace-column-width"))
      .toBe("36rem");
    expect(setItem).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(setItem.mock.calls[0]![0] as string)).toBe("36");

    view.unmount();
    expect(target.style.getPropertyValue("--column-workspace-column-width"))
      .toBe("");
  });

  it("commits a sub-frame request before the page is hidden", () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    render(<WidthHarness workspaceRenders={{ count: 0 }} />);
    const slider = screen.getByRole("slider", { name: "Column width" });

    fireEvent.wheel(slider, { deltaY: 1 });
    fireEvent(window, new Event("pagehide"));

    expect(setItem).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(setItem.mock.calls[0]![0] as string)).toBe("22");
  });
});

function WidthHarness({
  workspaceRenders,
  beforeWidthChange = () => undefined
}: Readonly<{
  workspaceRenders: { count: number };
  beforeWidthChange?: () => void;
}>) {
  const target = useRef<HTMLElement>(null);
  return <>
    <main ref={target} aria-label="Width target">
      <WorkspaceRenderProbe renders={workspaceRenders} />
    </main>
    <WorkspaceColumnWidthControl
      scope={scope}
      viewport={target}
      beforeWidthChange={beforeWidthChange}
    />
  </>;
}

function WorkspaceRenderProbe({
  renders
}: Readonly<{ renders: { count: number } }>) {
  renders.count += 1;
  return null;
}
