// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
  waitFor
} from "@testing-library/react";
import { useRef } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { WorkspaceColumnWidthControl } from "../../../src/features/workspace/WorkspaceColumnWidthControl";
import { principalRef } from "../helpers/public-api-refs";

const firstScope = {
  apiOrigin: "https://api.example.test",
  principalRef: principalRef("principal:user:width")
};
const secondScope = {
  apiOrigin: "https://api.example.test",
  principalRef: principalRef("principal:user:other-width")
};

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("WorkspaceColumnWidthControl", () => {
  it("applies width without rerendering its workspace sibling", async () => {
    const workspaceRenders = { count: 0 };
    const view = render(<WidthHarness workspaceRenders={workspaceRenders} />);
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
    expect(workspaceRenders.count).toBe(1);

    fireEvent.keyDown(slider, { key: "End" });
    fireEvent.keyUp(slider, { key: "End" });
    expect(slider.getAttribute("aria-valuenow")).toBe("36");
    expect(target.style.getPropertyValue("--column-workspace-column-width"))
      .toBe("36rem");

    view.unmount();
    expect(target.style.getPropertyValue("--column-workspace-column-width"))
      .toBe("");
  });

  it("restores a sub-frame request after the page is hidden", () => {
    render(<WidthHarness workspaceRenders={{ count: 0 }} />);
    const slider = screen.getByRole("slider", { name: "Column width" });

    fireEvent.wheel(slider, { deltaY: 1 });
    fireEvent(window, new Event("pagehide"));

    const restored = render(<WidthHarness workspaceRenders={{ count: 0 }} />);
    expect(within(restored.container).getByRole("main", {
      name: "Width target"
    }).style
      .getPropertyValue("--column-workspace-column-width")).toBe("22rem");
  });

  it("keeps queued width input with the user who requested it", () => {
    const view = render(<WidthHarness workspaceRenders={{ count: 0 }} />);
    fireEvent.wheel(screen.getByRole("slider", { name: "Column width" }), {
      deltaY: 1
    });

    view.rerender(
      <WidthHarness scope={secondScope} workspaceRenders={{ count: 0 }} />
    );
    expect(within(view.container).getByRole("main", {
      name: "Width target"
    }).style.getPropertyValue("--column-workspace-column-width")).toBe("20rem");

    view.rerender(<WidthHarness workspaceRenders={{ count: 0 }} />);
    expect(within(view.container).getByRole("main", {
      name: "Width target"
    }).style.getPropertyValue("--column-workspace-column-width")).toBe("22rem");
    view.rerender(
      <WidthHarness scope={secondScope} workspaceRenders={{ count: 0 }} />
    );
    expect(within(view.container).getByRole("main", {
      name: "Width target"
    }).style.getPropertyValue("--column-workspace-column-width")).toBe("20rem");
  });
});

function WidthHarness({
  workspaceRenders,
  scope = firstScope
}: Readonly<{
  workspaceRenders: { count: number };
  scope?: typeof firstScope;
}>) {
  const target = useRef<HTMLElement>(null);
  return <>
    <main ref={target} aria-label="Width target">
      <WorkspaceRenderProbe renders={workspaceRenders} />
    </main>
    <WorkspaceColumnWidthControl
      scope={scope}
      viewport={target}
      beforeWidthChange={() => undefined}
    />
  </>;
}

function WorkspaceRenderProbe({
  renders
}: Readonly<{ renders: { count: number } }>) {
  renders.count += 1;
  return null;
}
