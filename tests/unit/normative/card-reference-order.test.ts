// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { DetailFacts, ReferenceFact } from "../../../src/ui/DetailFacts";

import { cardReferenceOrderViolations } from "../helpers/card-reference-order";

afterEach(cleanup);

function inspect(markup: string) {
  const root = document.createElement("div");
  root.innerHTML = markup;
  return cardReferenceOrderViolations(root);
}

describe("reference-first card metadata", () => {
  it("keeps the reference as metadata without an icon or visible caption", () => {
    const view = render(createElement(DetailFacts, null,
      createElement(ReferenceFact, null, "job:one")));
    expect(screen.getByRole("term").textContent).toBe("");
    expect(screen.getByRole("definition", { name: "Reference" }).textContent).toBe("job:one");
    expect(view.container.querySelector("svg")).toBeNull();
    expect(cardReferenceOrderViolations(view.container)).toEqual([]);
  });
  it("allows the title before a leading Reference fact and subsequent metadata", () => {
    expect(inspect('<article class="detail-card"><strong>Spectrum</strong><dl><dt></dt><dd aria-label="Reference">upload:one</dd><dt>Size</dt><dd>42 bytes</dd></dl></article>')).toEqual([]);
  });

  it("flags every card with facts before Reference, including separate fact lists", () => {
    expect(inspect('<article class="detail-card"><strong>Job</strong><dl><dt>Analysis</dt><dd aria-label="Analysis value">kind</dd><dt></dt><dd aria-label="Reference">job:one</dd></dl></article><article class="detail-card"><strong>Result</strong><dl><dt>Provider</dt><dd>provider:one</dd></dl><dl><dt></dt><dd aria-label="Reference">result:one</dd></dl></article>')).toEqual([
      "Job: Reference follows Analysis",
      "Result: Reference follows Provider"
    ]);
  });

  it("checks nested cards independently and ignores unrelated definition lists", () => {
    expect(inspect('<dl><dt>State</dt><dd>Open</dd><dt></dt><dd aria-label="Reference">unrelated</dd></dl><article class="detail-card"><strong>Parent</strong><dl><dt></dt><dd aria-label="Reference">parent</dd></dl><section class="detail-card"><strong>Child</strong><dl><dt>Size</dt><dd>42</dd><dt></dt><dd aria-label="Reference">child</dd></dl></section></article>')).toEqual([
      "Child: Reference follows Size"
    ]);
  });

  it("does not invent Reference rows for cards identified by their heading or without an assigned reference", () => {
    expect(inspect('<article class="detail-card"><strong>project:one</strong><dl><dt>Created</dt><dd>today</dd></dl></article><article class="detail-card"><strong>New upload</strong></article>')).toEqual([]);
  });
});
