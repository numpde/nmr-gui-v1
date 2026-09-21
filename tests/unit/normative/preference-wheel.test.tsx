// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { WorkspaceColumnNavigationControl } from "../../../src/features/workspace/WorkspaceColumnNavigationControl";
import { IdentityColorKeyControl } from "../../../src/ui/IdentityColorKeyControl";
import ThemeToggle from "../../../src/ui/ThemeToggle";
import { initTheme, setTheme, THEME_KEY } from "../../../src/ui/theme";

beforeEach(() => {
  initTheme();
});

afterEach(() => {
  cleanup();
  setTheme("system");
  localStorage.clear();
  document.documentElement.classList.remove("dark-mode", "light-mode");
});

function wheel(control: HTMLElement, init: WheelEventInit): WheelEvent {
  const event = new WheelEvent("wheel", { bubbles: true, cancelable: true, ...init });
  fireEvent(control, event);
  return event;
}

describe("preference wheel interaction", () => {
  it.each([
    { deltaY: 1, ctrlKey: true },
    { deltaY: -1, metaKey: true },
    { deltaY: 0, deltaX: 10 },
    { deltaY: 1, deltaX: 10 }
  ])("leaves browser gestures alone: %j", (gesture) => {
    const change = vi.fn();
    render(<>
      <IdentityColorKeyControl value={0} onChange={change} />
      <WorkspaceColumnNavigationControl enabled={true} onChange={change} />
      <ThemeToggle />
    </>);
    for (const control of [...screen.getAllByRole("button"), screen.getByRole("slider")]) {
      expect(wheel(control, gesture).defaultPrevented).toBe(false);
    }
    expect(change).not.toHaveBeenCalled();
    expect(localStorage.getItem(THEME_KEY)).toBeNull();
  });

  it("selects navigation states without flipping on repeated wheel packets", () => {
    const change = vi.fn();
    const view = render(<WorkspaceColumnNavigationControl enabled={true} onChange={change} />);
    const control = screen.getByRole("button");
    act(() => {
      expect(wheel(control, { deltaY: -1 }).defaultPrevented).toBe(true);
      wheel(control, { deltaY: -1 });
    });
    expect(change.mock.calls).toEqual([[false], [false]]);
    const replacement = vi.fn();
    view.rerender(<WorkspaceColumnNavigationControl enabled={false} onChange={replacement} />);
    wheel(control, { deltaY: 1 });
    expect(replacement).toHaveBeenCalledWith(true);
    view.unmount();
    replacement.mockClear();
    expect(wheel(control, { deltaY: 1 }).defaultPrevented).toBe(false);
    expect(replacement).not.toHaveBeenCalled();
  });

  it("cycles themes in both wheel directions and retains click cycling and persistence", () => {
    const view = render(<ThemeToggle />);
    const control = screen.getByRole("button");
    for (const [deltaY, modes] of [
      [1, ["light", "dark", "system"]],
      [-1, ["dark", "light", "system"]]
    ] as const) {
      for (const mode of modes) {
        expect(wheel(control, { deltaY }).defaultPrevented).toBe(true);
        expect(control.title).toBe(`Theme: ${mode}`);
        expect(localStorage.getItem(THEME_KEY)).toBe(mode);
      }
    }
    // Wheel packets can arrive before React renders the preceding step.
    act(() => {
      wheel(control, { deltaY: -1 });
      wheel(control, { deltaY: 1 });
      wheel(control, { deltaY: -1 });
    });
    expect(control.title).toBe("Theme: dark");
    expect(document.documentElement.classList.contains("dark-mode")).toBe(true);
    expect(localStorage.getItem(THEME_KEY)).toBe("dark");
    view.unmount();
    render(<ThemeToggle />);
    const restored = screen.getByRole("button");
    expect(restored.title).toBe("Theme: dark");
    fireEvent.click(restored);
    expect(restored.title).toBe("Theme: system");
    wheel(restored, { deltaY: 1 });
    expect(restored.title).toBe("Theme: light");
    localStorage.setItem(THEME_KEY, "dark");
    fireEvent(window, new StorageEvent("storage", {
      key: THEME_KEY,
      storageArea: localStorage
    }));
    wheel(restored, { deltaY: -1 });
    expect(restored.title).toBe("Theme: light");
  });

  it("publishes one theme state to every mounted control", () => {
    render(<><ThemeToggle /><ThemeToggle /></>);
    const controls = screen.getAllByRole("button");
    fireEvent.click(controls[0]!);
    expect(controls.map((control) => control.title)).toEqual([
      "Theme: light",
      "Theme: light"
    ]);
  });
});
