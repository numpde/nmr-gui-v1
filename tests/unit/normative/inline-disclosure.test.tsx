// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { InlineDisclosure } from "../../../src/ui/InlineDisclosure";
import { InteractiveCard } from "../../../src/features/workspace/InteractiveCard";

afterEach(cleanup);

it("keeps an accessible section name and focus while revealing content inside a selectable card", () => {
  const onActivate = vi.fn();
  render(<InteractiveCard reference={null} activation={{ label: "Select item", selected: false, disabled: false, onActivate }}
    heading="Item">
    <InlineDisclosure label="Additional details"><p>Supporting facts</p></InlineDisclosure>
  </InteractiveCard>);
  const toggle = screen.getByRole("button", { name: "Additional details" });
  const content = document.getElementById(toggle.getAttribute("aria-controls")!);
  expect(toggle.textContent).toBe("");
  expect(toggle.title).toBe("Additional details");
  expect(content?.hidden).toBe(true);
  expect(content?.compareDocumentPosition(toggle) ?? 0)
    .toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  toggle.focus();
  for (const expanded of [true, false]) {
    fireEvent.click(toggle);
    expect(toggle.textContent).toBe("");
    expect(toggle.getAttribute("aria-expanded")).toBe(String(expanded));
    expect(content?.hidden).toBe(!expanded);
    expect(document.activeElement).toBe(toggle);
    expect(onActivate).not.toHaveBeenCalled();
  }
});

it("allows initially expanded details to be collapsed", () => {
  render(<InlineDisclosure label="Provenance" initiallyExpanded><p>Supporting facts</p></InlineDisclosure>);
  const toggle = screen.getByRole("button", { name: "Provenance" });
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  fireEvent.click(toggle);
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
});
