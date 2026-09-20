// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { ProgressiveFacts } from "../../../src/ui/ProgressiveFacts";

afterEach(cleanup);
const facts = ["Project", "Submitter", "Operation", "Request fingerprint", "Input fingerprint"]
  .map(label => ({ label, value: <button>{`Copy ${label}`}</button> }));

it("reveals complete fact groups, keeps the control below them, and collapses after the last group", () => {
  render(<ProgressiveFacts label="Job facts" facts={facts} />);
  const toggle = screen.getByRole("button", { name: "Show more of Job facts" });
  const content = document.getElementById(toggle.getAttribute("aria-controls")!)!;
  expect(content.querySelectorAll("button").length).toBe(0);
  toggle.focus();
  for (const count of [3, 5, 0]) {
    fireEvent.click(toggle);
    expect(content.querySelectorAll("dt").length).toBe(count);
    expect(content.querySelectorAll("dd").length).toBe(count);
    expect(content.querySelectorAll("button").length).toBe(count);
    expect(content.compareDocumentPosition(toggle) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(document.activeElement).toBe(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe(String(count > 0));
    expect(toggle.title).toBe(`${count === 5 ? "Show less" : "Show more"} of Job facts`);
    if (count > 0) expect(within(content).getAllByRole("term").map(term => term.textContent))
      .toEqual(facts.slice(0, count).map(fact => fact.label));
  }
});

it("omits the control when there are no additional facts", () => {
  render(<ProgressiveFacts label="Job facts" facts={[]} />);
  expect(screen.queryByRole("button")).toBeNull();
});
