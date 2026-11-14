// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ColumnJobMembershipFact } from "../../../src/features/workspace/ColumnJobMembershipFact";

afterEach(cleanup);

it("uses the same checkbox for viewing, editing, and saving", () => {
  const onChange = vi.fn();
  const show = (selected: boolean, editing = false, disabled = false, saving = false) =>
    <dl><ColumnJobMembershipFact selected={selected} editing={editing} disabled={disabled}
      loading={false} saving={saving} unconfirmed={false} label="Attachment choice"
      onChange={onChange} /></dl>;
  const view = render(show(true));
  const checkbox = () => screen.getByRole<HTMLInputElement>("checkbox");
  expect(screen.getByRole("term").textContent).toBe("Attached");
  expect(screen.queryByText(/^Use this /)).toBeNull();
  view.rerender(show(false));
  expect(screen.queryByRole("term")).toBeNull();
  expect(screen.queryByRole("checkbox")).toBeNull();
  view.rerender(show(true));
  expect(checkbox().checked).toBe(true);
  expect(checkbox().disabled).toBe(true);
  checkbox().click();
  expect(onChange).not.toHaveBeenCalled();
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

it("does not present uncertain membership as an unchecked box", () => {
  const show = (selected: boolean | null, unconfirmed: boolean) =>
    <dl><ColumnJobMembershipFact selected={selected} editing disabled={false}
      loading={false} saving={false} unconfirmed={unconfirmed} label="Attachment choice"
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


it("distinguishes pending, unknown, known and unconfirmed membership without visible transient labels", () => {
  const show = (selected: boolean | null, loading: boolean, unconfirmed = false) =>
    <dl><ColumnJobMembershipFact {...{ selected, loading, unconfirmed }} editing={false}
      disabled={false} saving={false} label="Attachment choice" onChange={vi.fn()} /></dl>;
  const view = render(show(null, true));
  const stateLabel = () => view.container.querySelector(".column-workspace__state-label");
  expect(stateLabel()?.textContent).toMatch(/\S/);
  expect(view.container.querySelector('[data-status-mark="unknown"]')).toBeNull();
  expect(view.container.querySelector('[data-status-mark="progress"]')).not.toBeNull();
  expect(screen.queryByRole("checkbox")).toBeNull();
  view.rerender(show(null, false));
  expect(view.container.querySelector('[data-status-mark="unknown"]')).not.toBeNull();
  expect(view.container.querySelector('[data-status-mark="progress"]')).toBeNull();
  expect(stateLabel()?.textContent).toMatch(/\S/);
  for (const selected of [false, true]) {
    view.rerender(show(selected, true));
    if (selected) expect(screen.getByRole<HTMLInputElement>("checkbox").checked).toBe(true);
    else expect(screen.queryByRole("term")).toBeNull();
    expect(screen.queryByText("Unknown")).toBeNull();
  }
  view.rerender(show(null, true, true));
  expect(screen.getByText("Selection unconfirmed")).toBeTruthy();
  expect(screen.queryByRole("checkbox")).toBeNull();
});


it.each([
  { selected: false, editing: false, saving: false, unconfirmed: false, visible: false },
  { selected: false, editing: true, saving: false, unconfirmed: false, visible: true },
  { selected: true, editing: false, saving: false, unconfirmed: false, visible: true },
  { selected: true, editing: true, saving: false, unconfirmed: false, visible: true },
  { selected: null, editing: false, saving: false, unconfirmed: false, visible: true },
  { selected: false, editing: false, saving: true, unconfirmed: false, visible: true },
  { selected: false, editing: false, saving: false, unconfirmed: true, visible: true }
] as const)("shows only meaningful membership rows: %j", ({ visible, ...state }) => {
  const { container } = render(<dl><ColumnJobMembershipFact {...state} loading={false}
    disabled={false} label="Attachment choice" onChange={vi.fn()} /></dl>);
  expect(container.querySelector("dt") !== null).toBe(visible);
  expect(container.querySelector("dd") !== null).toBe(visible);
  if (state.editing) expect(screen.getByRole<HTMLInputElement>("checkbox").checked).toBe(state.selected);
});
