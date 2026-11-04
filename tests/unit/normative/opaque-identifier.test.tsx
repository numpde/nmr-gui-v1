// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OpaqueIdentifier } from "../../../src/ui/OpaqueIdentifier";

const VALUE = `analysis_result:sha256:${"0123456789abcdef".repeat(4)}`;
let width = 100;
let resize: () => void;
const disconnect = vi.fn();
beforeEach(() => {
  disconnect.mockClear();
  width = 100;
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => width);
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(500);
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: () => void) { resize = callback; }
    observe() {}
    disconnect = disconnect;
  });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("OpaqueIdentifier", () => {
  it.each([VALUE, "job:short", `schema:${"🧪".repeat(20)}`, "abcd", ""])("keeps every original character in consecutive DOM spans: %s", value => {
    render(<OpaqueIdentifier value={value} label="reference" />);
    const code = screen.getByLabelText(value);
    expect(code.textContent).toBe(value);
    expect(code.textContent).not.toContain("…");
  });

  it("can wrap in linked content without introducing a nested control", () => {
    render(<a href="#result"><OpaqueIdentifier value={VALUE} label="reference" copy="never" abbreviate={false} /></a>);
    expect(screen.getByLabelText(VALUE).textContent).toBe(VALUE);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("copies the original value exactly", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    render(<OpaqueIdentifier value={VALUE} label="result reference" />);
    await user.click(screen.getByRole("button", { name: "Copy result reference" }));
    expect(writeText).toHaveBeenCalledExactlyOnceWith(VALUE);
  });

  it("offers conditional copy according to rendered overflow and reacts to resizing", () => {
    render(<OpaqueIdentifier value={VALUE} label="reference" copy="when-compacted" />);
    expect(screen.getByRole("button", { name: "Copy reference" })).toBeTruthy();
    act(() => { width = 800; resize(); });
    expect(screen.queryByRole("button", { name: "Copy reference" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Show full reference" })).toBeNull();
    act(() => { width = 100; resize(); });
    expect(screen.getByRole("button", { name: "Copy reference" })).toBeTruthy();
  });

  it("reveals and collapses the same complete value using the keyboard, and resets for another value", async () => {
    const user = userEvent.setup();
    const view = render(<OpaqueIdentifier value={VALUE} label="reference" copy="never" />);
    const reveal = screen.getByRole("button", { name: "Show full reference" });
    reveal.focus();
    await user.keyboard("{Enter}");
    expect(reveal.getAttribute("aria-expanded")).toBe("true");
    expect(document.getElementById(reveal.getAttribute("aria-controls")!)?.textContent).toBe(VALUE);
    expect(screen.queryByRole("button", { name: "Copy reference" })).toBeNull();
    await user.keyboard(" ");
    expect(reveal.getAttribute("aria-expanded")).toBe("false");
    await user.keyboard("{Enter}");
    view.rerender(<OpaqueIdentifier value="another:value" label="reference" copy="never" />);
    expect(screen.getByRole("button", { name: "Show full reference" }).getAttribute("aria-expanded")).toBe("false");
    view.unmount();
    expect(disconnect).toHaveBeenCalled();
  });
});
