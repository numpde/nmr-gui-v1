// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OpaqueIdentifier } from "../../../src/ui/OpaqueIdentifier";

const VALUE = `analysis_result:sha256:${"0123456789abcdef".repeat(4)}`;
let width = 100;
let resize: () => void;
const disconnect = vi.fn();
const previousFonts = Object.getOwnPropertyDescriptor(document, "fonts");
let fontEvents: EventTarget;
let capAscent = 11;
const capMeasurement = vi.fn(() => ({ actualBoundingBoxAscent: capAscent, actualBoundingBoxDescent: 0 }));
const measuredWidth = (element: HTMLElement) => element.classList.contains("opaque-identifier__measure")
  ? Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(element.dataset.measureText ?? element.textContent ?? "")).length * 8
  : element.classList.contains("opaque-identifier__actions") ? 24 : width;
beforeEach(() => {
  disconnect.mockClear();
  capMeasurement.mockClear();
  capAscent = 11;
  fontEvents = new EventTarget();
  Object.defineProperty(document, "fonts", { configurable: true, value: fontEvents });
  width = 100;
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => width);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    return { x: 0, y: 0, width: measuredWidth(this), height: 24, top: 0, bottom: 24, left: 0, right: measuredWidth(this), toJSON() {} };
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    font: "", measureText: capMeasurement
  } as unknown as CanvasRenderingContext2D);
  const computedStyle = window.getComputedStyle.bind(window);
  vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) => {
    const style = computedStyle(element, pseudo);
    style.width = `${measuredWidth(element as HTMLElement)}px`;
    style.columnGap = "5.6px";
    style.fontSize = "16px";
    return style;
  });
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: () => void) { resize = callback; }
    observe() {}
    disconnect = disconnect;
  });
});
afterEach(() => {
  cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals();
  if (previousFonts === undefined) Reflect.deleteProperty(document, "fonts");
  else Object.defineProperty(document, "fonts", previousFonts);
});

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

  it("keeps copy focused and bound to the current value across disclosure and value changes", async () => {
    width = 1600;
    const user = userEvent.setup();
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    const view = render(<OpaqueIdentifier value={VALUE} label="reference" />);
    await user.click(screen.getByRole("button", { name: `reference: ${VALUE}` }));
    expect(screen.getByRole("button", { name: `reference: ${VALUE}` }).getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByLabelText(VALUE).textContent).toBe(VALUE);
    await user.click(screen.getByRole("button", { name: "Copy reference" }));
    expect(writeText).toHaveBeenLastCalledWith(VALUE);
    view.rerender(<OpaqueIdentifier value="job:short" label="reference" />);
    expect(screen.queryByRole("button", { name: "reference: job:short" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Copy reference" }));
    await user.click(screen.getByRole("button", { name: "Copy reference" }));
    expect(writeText).toHaveBeenLastCalledWith("job:short");
  });

  it("keeps a focused full value readable while its disclosure is unavailable", async () => {
    const value = "execution_attempt:1234567890";
    const user = userEvent.setup();
    render(<OpaqueIdentifier value={value} label="reference" copy="never" />);
    const reveal = screen.getByRole("button", { name: `reference: ${value}` });
    await user.tab();
    expect(document.activeElement).toBe(reveal);
    act(() => { width = 800; resize(); });
    expect(reveal.getAttribute("aria-disabled")).toBe("true");
    await user.keyboard("{Enter} ");
    expect(reveal.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(reveal);
    await user.tab();
    expect(screen.queryByRole("button", { name: `reference: ${value}` })).toBeNull();
  });

  it("refreshes alignment on font loading without a resize and removes the listener on unmount", () => {
    const view = render(<OpaqueIdentifier value={VALUE} label="reference" />);
    const identifier = screen.getByLabelText(VALUE).closest<HTMLElement>(".opaque-identifier")!;
    expect(identifier.style.getPropertyValue("--identifier-cap-height")).toBe("11px");
    act(() => { capAscent = 13; fontEvents.dispatchEvent(new Event("loadingdone")); });
    expect(identifier.style.getPropertyValue("--identifier-cap-height")).toBe("13px");
    view.unmount();
    const calls = capMeasurement.mock.calls.length;
    fontEvents.dispatchEvent(new Event("loadingdone"));
    expect(capMeasurement.mock.calls.length).toBe(calls);
  });

  it("reveals and collapses the same complete value using the keyboard, and resets for another value", async () => {
    const user = userEvent.setup();
    const view = render(<OpaqueIdentifier value={VALUE} label="reference" copy="never" />);
    const reveal = screen.getByRole("button", { name: `reference: ${VALUE}` });
    reveal.focus();
    await user.keyboard("{Enter}");
    expect(reveal.getAttribute("aria-expanded")).toBe("true");
    expect(document.getElementById(reveal.getAttribute("aria-controls")!)?.textContent).toBe(VALUE);
    expect(screen.queryByRole("button", { name: "Copy reference" })).toBeNull();
    await user.keyboard(" ");
    expect(reveal.getAttribute("aria-expanded")).toBe("false");
    await user.keyboard("{Enter}");
    view.rerender(<OpaqueIdentifier value={`${VALUE}:another`} label="reference" copy="never" />);
    expect(screen.getByRole("button", { name: `reference: ${VALUE}:another` }).getAttribute("aria-expanded")).toBe("false");
    view.unmount();
    expect(disconnect).toHaveBeenCalled();
  });
});
