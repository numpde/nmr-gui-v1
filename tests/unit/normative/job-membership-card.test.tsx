// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { JobMembershipCard } from "../../../src/features/workspace/JobMembershipCard";
import { providerIdentityColor } from "../../../src/ui/identity-color";
import type { JobMembershipChoice } from "../../../src/features/workspace/ColumnJobMembershipFact";
import { providerRef } from "../helpers/public-api-refs";

afterEach(cleanup);

function fixture(noun: string, overrides: Partial<JobMembershipChoice> = {}) {
  const change = vi.fn();
  const navigate = vi.fn();
  const nested = vi.fn();
  function Fixture() {
    const [selected, setSelected] = useState(false);
    return <JobMembershipCard reference={null} id="member" heading={`${noun} heading`}
      identityColor={providerIdentityColor(providerRef("provider:fixture"), 0)}
      {...(noun === "upload" ? { browsingActivation: {
        label: "Show details", disabled: false, selected: false, onActivate: navigate
      } } : {})}
      choice={{ selected, loading: false, editing: true, disabled: false, saving: false, unconfirmed: false,
        label: `Use ${noun}`, onChange: next => { change(next); setSelected(next); }, ...overrides }}>
      {membership => <><p>Card body</p><dl>{membership}</dl>
        <button onClick={nested}>Information</button><a href="#docs">Documentation</a></>}
    </JobMembershipCard>;
  }
  const view = render(<Fixture />);
  return { ...view, change, navigate, nested };
}

it.each(["provider", "upload"])("uses the %s checkbox as the sole selection action and keyboard target", noun => {
  const { change, navigate } = fixture(noun);
  const checkbox = screen.getByRole<HTMLInputElement>("checkbox");
  expect(screen.queryByRole("button", { name: `Use ${noun}` })).toBeNull();
  fireEvent.click(screen.getByText("Card body"));
  expect(checkbox.checked).toBe(true);
  expect(change).toHaveBeenCalledExactlyOnceWith(true);
  expect(document.activeElement).toBe(checkbox);
  fireEvent.click(checkbox);
  expect(checkbox.checked).toBe(false);
  expect(change).toHaveBeenCalledTimes(2);
  expect(change).toHaveBeenLastCalledWith(false);
  expect(navigate).not.toHaveBeenCalled();
});

it.each(["provider", "upload"])("preserves %s browsing behavior outside selection mode", noun => {
  const { change, navigate } = fixture(noun, { editing: false });
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect(screen.queryByText("Attached")).toBeNull();
  fireEvent.click(screen.getByText("Card body"));
  expect(change).not.toHaveBeenCalled();
  expect(navigate).toHaveBeenCalledTimes(noun === "upload" ? 1 : 0);
});

it.each([
  { disabled: true }, { saving: true }, { unconfirmed: true }, { selected: null }
])("never bypasses checkbox admission from the card: %j", overrides => {
  const { change, navigate } = fixture("upload", overrides);
  fireEvent.click(screen.getByText("Card body"));
  expect(change).not.toHaveBeenCalled();
  expect(navigate).not.toHaveBeenCalled();
});

it("keeps nested actions and links independent of selection", () => {
  const { change, nested } = fixture("provider");
  fireEvent.click(screen.getByRole("button", { name: "Information" }));
  fireEvent.click(screen.getByRole("link", { name: "Documentation" }));
  expect(nested).toHaveBeenCalledOnce();
  expect(change).not.toHaveBeenCalled();
});

it("keeps Upload details available as an explicit action during selection", () => {
  const { change, navigate } = fixture("upload");
  fireEvent.click(screen.getByRole("button", { name: "Show details" }));
  expect(navigate).toHaveBeenCalledOnce();
  expect(change).not.toHaveBeenCalled();
});
