// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ProgressiveText } from "../../../src/features/workspace/ProgressiveText";
import { InteractiveCard } from "../../../src/features/workspace/InteractiveCard";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ProgressiveText", () => {
  it("flows Markdown soft breaks while preserving paragraphs and structured content", () => {
    const { container } = render(<ProgressiveText format="markdown" label="offering"
      text={'Proposes ranked candidate\nmolecular structures.\n\nProvide **both** spectra:\n\n- Proton\n- Carbon-13\n\n[Instructions](https://example.com/input)\n\n```text\nfirst\nsecond\n```'} />);
    expect(container.querySelectorAll("p")).toHaveLength(3);
    expect(container.querySelector("p")?.textContent)
      .toBe("Proposes ranked candidate\nmolecular structures.");
    expect(container.querySelector("br")).toBeNull();
    expect(screen.getByText("both").tagName).toBe("STRONG");
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByRole("link", { name: "Instructions" }).getAttribute("href"))
      .toBe("https://example.com/input");
    expect(screen.getByRole("link", { name: "Instructions" }).getAttribute("target"))
      .toBe("_blank");
    expect(screen.getByRole("link", { name: "Instructions" }).getAttribute("rel"))
      .toBe("noopener noreferrer");
    expect(screen.getByRole("link", { name: "Instructions" }).getAttribute("aria-description"))
      .toBe("Opens in a new tab");
    expect(container.querySelector("pre code")?.textContent).toBe("first\nsecond\n");
  });

  it("does not render raw HTML or executable Markdown links", () => {
    const { container } = render(<ProgressiveText format="markdown" label="offering"
      text={'<img src="x" onerror="alert(1)">\n\n[Unsafe](javascript:alert%281%29)'} />);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("Unsafe").closest("a")).toBeNull();
  });

  it("leaves email and same-page links in their native context", () => {
    render(<ProgressiveText format="markdown" label="offering"
      text="[Contact](mailto:help@example.com) [Section](#section)" />);
    for (const name of ["Contact", "Section"]) {
      const link = screen.getByRole("link", { name });
      expect(link.hasAttribute("target")).toBe(false);
      expect(link.hasAttribute("aria-description")).toBe(false);
    }
  });

  it("preserves a focused Markdown link when the text rerenders", () => {
    const view = render(<ProgressiveText format="markdown" label="offering"
      text="[Instructions](https://example.com/input)" />);
    const link = screen.getByRole("link", { name: "Instructions" });
    link.focus();
    view.rerender(<ProgressiveText format="markdown" label="offering"
      text={"[Instructions](https://example.com/input)\n\nMore details."} />);
    expect(screen.getByRole("link", { name: "Instructions" })).toBe(link);
    expect(document.activeElement).toBe(link);
  });

  it("reveals overflowing text in stable chunks and resets for new text", () => {
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get")
      .mockImplementation(function (this: HTMLElement) {
        return this.textContent === "Long free-form text" ? 512 : 16;
      });
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get")
      .mockImplementation(function (this: HTMLElement) {
        const lines = Number(
          this.style.getPropertyValue("-webkit-line-clamp")
        );
        return Number.isFinite(lines) ? lines * 16 : 0;
      });

    const view = render(
      <ProgressiveText text="Long free-form text" label="provider report" />
    );
    const content = screen.getByText("Long free-form text");
    const reveal = screen.getByRole("button", {
      name: "Show more of provider report"
    });
    expect(reveal.getAttribute("aria-controls")).toBe(content.id);
    expect(reveal.getAttribute("title")).toBe(reveal.getAttribute("aria-label"));
    expect(reveal.getAttribute("aria-expanded")).toBe("false");
    expect(reveal.textContent).toBe("");

    reveal.focus();
    fireEvent.click(reveal);
    expect(reveal.textContent).toBe("");
    expect(reveal.getAttribute("aria-expanded")).toBe("true");
    expect(reveal.querySelector("svg")?.getAttribute("data-action")).toBe("expand");
    fireEvent.click(reveal);
    fireEvent.click(reveal);
    expect(screen.getByRole("button", {
      name: "Show less of provider report"
    })).toBe(reveal);
    expect(document.activeElement).toBe(reveal);
    expect(reveal.getAttribute("title")).toBe(reveal.getAttribute("aria-label"));
    expect(reveal.getAttribute("aria-expanded")).toBe("true");
    expect(reveal.textContent).toBe("");

    fireEvent.click(reveal);
    expect(screen.getByRole("button", {
      name: "Show more of provider report"
    })).toBe(reveal);
    expect(reveal.getAttribute("title")).toBe(reveal.getAttribute("aria-label"));
    expect(reveal.getAttribute("aria-expanded")).toBe("false");
    expect(reveal.textContent).toBe("");

    view.rerender(
      <ProgressiveText text="Brief text" label="provider report" />
    );
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("reveals a long Project description without activating its card", () => {
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get")
      .mockReturnValue(128);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get")
      .mockImplementation(function (this: HTMLElement) {
        return Number(this.style.getPropertyValue("-webkit-line-clamp")) * 16;
      });
    const onActivate = vi.fn();
    render(
      <InteractiveCard reference={null} activation={{
        label: "Select Project",
        selected: false,
        disabled: false,
        onActivate
      }} heading={<ProgressiveText
          presentation="card-heading"
          text="A long human-readable Project description"
          label="Project description"
        />}
      />
    );

    const reveal = screen.getByRole("button", {
      name: "Show more of Project description"
    });
    fireEvent.click(reveal);
    expect(onActivate).not.toHaveBeenCalled();
    expect(screen.getByRole("button", {
      name: "Show less of Project description"
    })).toBe(reveal);
    expect(reveal.getAttribute("aria-expanded")).toBe("true");
    expect(reveal.textContent).toBe("");
  });
});
