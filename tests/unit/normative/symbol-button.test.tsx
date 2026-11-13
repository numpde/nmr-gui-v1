// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ACTION_SYMBOL_PATHS, SymbolButton } from "../../../src/ui/SymbolButton";
import { STATUS_MARK_PATHS, StatusMark, type StatusMarkKind } from "../../../src/ui/StatusDisplay";

afterEach(cleanup);

it("gives an icon action a stable accessible name and default tooltip through its states", () => {
  const props = { label: "Save description", symbol: "✓" as const, disabled: false, onClick: vi.fn() };
  const view = render(<SymbolButton {...props} busy={false} />);
  const button = screen.getByRole<HTMLButtonElement>("button", { name: props.label });
  expect(button.title).toBe(props.label);
  expect(button.querySelector('[aria-hidden="true"]')).not.toBeNull();
  view.rerender(<SymbolButton {...props} busy />);
  expect(button.title).toBe(props.label);
  expect(button.disabled).toBe(true);
  fireEvent.click(button);
  expect(props.onClick).not.toHaveBeenCalled();
  view.rerender(<SymbolButton {...props} busy={false} tooltip="Save these changes" />);
  expect(button.title).toBe("Save these changes");
});

it("renders every shared status and action symbol without relying on a font glyph", () => {
  for (const kind of Object.keys(STATUS_MARK_PATHS) as StatusMarkKind[]) {
    const { container, unmount } = render(<StatusMark kind={kind} />);
    const mark = container.querySelector(`[data-status-mark="${kind}"]`);
    expect(mark?.getAttribute("aria-hidden")).toBe("true");
    expect(mark?.querySelector("svg path")?.getAttribute("d")).toBeTruthy();
    expect(mark?.textContent).toBe("");
    unmount();
  }
  for (const symbol of Object.keys(ACTION_SYMBOL_PATHS) as (keyof typeof ACTION_SYMBOL_PATHS)[]) {
    const { container, unmount } = render(<SymbolButton label="Action" symbol={symbol}
      busy={false} disabled={false} onClick={() => {}} />);
    const mark = container.querySelector('[aria-hidden="true"]');
    expect(mark?.querySelector("svg path")?.getAttribute("d")).toBeTruthy();
    expect(mark?.textContent).toBe("");
    unmount();
  }
});

it("reports restartable read activity without changing its owner's admission", () => {
  const onClick = vi.fn();
  const view = render(<SymbolButton label="Refresh providers" symbol="↻"
    busy={false} aria-busy="true" disabled={false} onClick={onClick} />);
  const button = screen.getByRole<HTMLButtonElement>("button", { name: "Refresh providers" });
  expect(button.disabled).toBe(false);
  expect(button.getAttribute("aria-busy")).toBe("true");
  expect(button.querySelector(".action-symbol--busy")).not.toBeNull();
  fireEvent.click(button);
  expect(onClick).toHaveBeenCalledOnce();
  view.rerender(<SymbolButton label="Refresh providers" symbol="↻"
    busy={false} aria-busy="false" disabled={false} onClick={onClick} />);
  expect(button.querySelector(".action-symbol--busy")).toBeNull();
});

it("submits the owning form without a synthetic click handler and honors disabled", () => {
  const submit = vi.fn(event => event.preventDefault());
  const view = render(<form onSubmit={submit}>
    <SymbolButton type="submit" label="Upload file" symbol="↑" busy={false} disabled={false} />
  </form>);
  const button = screen.getByRole<HTMLButtonElement>("button", { name: "Upload file" });
  fireEvent.click(button);
  expect(submit).toHaveBeenCalledOnce();
  view.rerender(<form onSubmit={submit}>
    <SymbolButton type="submit" label="Upload file" symbol="↑" busy={false} disabled />
  </form>);
  fireEvent.click(button);
  expect(submit).toHaveBeenCalledOnce();
});
