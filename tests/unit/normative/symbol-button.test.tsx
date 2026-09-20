// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SymbolButton } from "../../../src/ui/SymbolButton";

afterEach(cleanup);

it("gives an icon action a stable accessible name and default tooltip through its states", () => {
  const props = { label: "Save description", symbol: "✓", disabled: false, onClick: vi.fn() };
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
