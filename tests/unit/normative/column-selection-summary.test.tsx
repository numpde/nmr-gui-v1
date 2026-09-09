// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { ColumnSelectionSummary } from "../../../src/features/workspace/ColumnSelectionSummary";

afterEach(cleanup);

it.each(["provider", "upload"] as const)("identifies every selected %s even when descriptions collide or are missing", (noun) => {
  const members = [
    { reference: `${noun}:first`, label: "Spectrum" },
    { reference: `${noun}:second`, label: "Spectrum" },
    { reference: `${noun}:third` },
    { reference: `${noun}:fourth`, label: "No changes" }
  ];
  render(<ColumnSelectionSummary noun={noun} members={members} />);
  const list = screen.getByRole("list", { name: `Selected ${noun}s` });
  const items = within(list).getAllByRole("listitem");
  expect(items).toHaveLength(members.length);
  members.forEach((member, index) => {
    expect(items[index]!.title).toBe(member.reference);
    if (member.label !== undefined) expect(within(items[index]!).getByText(member.label)).toBeTruthy();
  });
  expect(within(items[0]!).getByLabelText(members[0]!.reference)).toBeTruthy();
  expect(within(items[1]!).getByLabelText(members[1]!.reference)).toBeTruthy();
  expect(within(items[2]!).getByLabelText(members[2]!.reference)).toBeTruthy();
  expect(items[3]!.textContent).toBe("No changes");
  expect(within(list).queryByRole("button", { name: /^Copy/ })).toBeNull();
});
