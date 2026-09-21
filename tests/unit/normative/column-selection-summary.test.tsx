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

it.each(["provider", "upload"] as const)("links each current %s member to its own card without nesting disclosure controls", (noun) => {
  const members = [
    { reference: `${noun}:first`, label: "Spectrum" },
    { reference: `${noun}:second`, label: "Spectrum" },
    { reference: `${noun}:third` }
  ];
  const { rerender } = render(<ColumnSelectionSummary noun={noun} members={members} linkMembers />);
  const links = screen.getAllByRole("link");
  expect(links).toHaveLength(3);
  expect(links.map((link) => link.getAttribute("aria-label"))).toEqual([
    `Go to ${noun}: Spectrum (${noun}:first)`,
    `Go to ${noun}: Spectrum (${noun}:second)`,
    `Go to ${noun}: ${noun}:third`
  ]);
  members.forEach((member, index) => {
    expect(decodeURIComponent(links[index]!.getAttribute("href")!)).toBe(`#workspace-${noun}-${member.reference}`);
    expect(links[index]!.title).toBe(`Go to ${noun}`);
    expect(links[index]!.textContent).toBe("");
    expect(links[index]!.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    expect(links[index]!.querySelector("button")).toBeNull();
  });
  rerender(<ColumnSelectionSummary noun={noun} members={members} />);
  expect(screen.queryByRole("link")).toBeNull();
});
