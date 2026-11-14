// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ColumnJobMembershipFact } from "../../../src/features/workspace/ColumnJobMembershipFact";

afterEach(cleanup);

it.each(["provider", "upload"])("uses the same %s checkbox for viewing, editing, and saving", (noun) => {
  const onChange = vi.fn();
  const show = (selected: boolean, editing = false, disabled = false, saving = false) =>
    <dl><ColumnJobMembershipFact selected={selected} editing={editing} disabled={disabled}
      saving={saving} unconfirmed={false} label={`Use example ${noun} for this Job`}
      onChange={onChange} /></dl>;
  const view = render(show(false));
  const checkbox = () => screen.getByRole<HTMLInputElement>("checkbox");
  expect(screen.getByRole("term").textContent).toBe("Attached");
  expect(screen.queryByText(`Use this ${noun}`)).toBeNull();
  expect(screen.getByRole("definition").textContent).toBe("");
  for (const selected of [false, true]) {
    view.rerender(show(selected));
    expect(checkbox().checked).toBe(selected);
    expect(checkbox().disabled).toBe(true);
    checkbox().click();
    expect(onChange).not.toHaveBeenCalled();
  }
  view.rerender(show(true, true));
  expect(checkbox().disabled).toBe(false);
  fireEvent.click(checkbox());
  expect(onChange).toHaveBeenCalledExactlyOnceWith(false);
  view.rerender(show(true, true, true));
  expect(checkbox().disabled).toBe(true);
  view.rerender(show(false, true, false, true));
  expect(checkbox().checked).toBe(false);
  expect(checkbox().disabled).toBe(true);
  expect(checkbox().getAttribute("aria-busy")).toBe("true");
  expect(view.container.querySelector('[data-status-mark="progress"]')).not.toBeNull();
});

it.each(["provider", "upload"])("does not present uncertain %s membership as an unchecked box", (noun) => {
  const show = (selected: boolean | null, unconfirmed: boolean) =>
    <dl><ColumnJobMembershipFact selected={selected} editing disabled={false}
      saving={false} unconfirmed={unconfirmed} label={`Use example ${noun} for this Job`}
      onChange={vi.fn()} /></dl>;
  const view = render(show(null, false));
  expect(screen.getByText("Unknown")).toBeTruthy();
  expect(screen.queryByRole("checkbox")).toBeNull();
  for (const selected of [null, false, true]) {
    view.rerender(show(selected, true));
    expect(screen.getByText("Selection unconfirmed")).toBeTruthy();
    expect(screen.queryByRole("checkbox")).toBeNull();
  }
});
