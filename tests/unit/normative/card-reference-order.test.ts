// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { ReferenceLabel } from "../../../src/ui/ReferenceLabel";

import { cardReferenceOrderViolations } from "../helpers/card-reference-order";

afterEach(cleanup);

function inspect(markup: string) {
  const root = document.createElement("div");
  root.innerHTML = markup;
  return cardReferenceOrderViolations(root);
}

describe("reference-first card metadata", () => {
  it("uses an SVG arrow while retaining Reference as its accessible name", () => {
    render(createElement(ReferenceLabel));
    const label = screen.getByRole("img", { name: "Reference" });
    expect(label.querySelector("svg path")).not.toBeNull();
    expect(label.textContent).not.toContain("Reference");
  });
  it("allows the title before a leading Reference fact and subsequent metadata", () => {
    expect(inspect('<article class="detail-card"><strong>Spectrum</strong><dl><dt><span data-reference-label aria-label="Reference">→</span></dt><dd>upload:one</dd><dt>Size</dt><dd>42 bytes</dd></dl></article>')).toEqual([]);
  });

  it("flags every card with facts before Reference, including separate fact lists", () => {
    expect(inspect('<article class="detail-card"><strong>Job</strong><dl><dt>Analysis</dt><dd>kind</dd><dt><span data-reference-label aria-label="Reference">→</span></dt><dd>job:one</dd></dl></article><article class="detail-card"><strong>Result</strong><dl><dt>Provider</dt><dd>provider:one</dd></dl><dl><dt><span data-reference-label aria-label="Reference">→</span></dt><dd>result:one</dd></dl></article>')).toEqual([
      "Job: Reference follows Analysis",
      "Result: Reference follows Provider"
    ]);
  });

  it("checks nested cards independently and ignores unrelated definition lists", () => {
    expect(inspect('<dl><dt>State</dt><dd>Open</dd><dt><span data-reference-label aria-label="Reference">→</span></dt><dd>unrelated</dd></dl><article class="detail-card"><strong>Parent</strong><dl><dt><span data-reference-label aria-label="Reference">→</span></dt><dd>parent</dd></dl><section class="detail-card"><strong>Child</strong><dl><dt>Size</dt><dd>42</dd><dt><span data-reference-label aria-label="Reference">→</span></dt><dd>child</dd></dl></section></article>')).toEqual([
      "Child: Reference follows Size"
    ]);
  });

  it("does not invent Reference rows for cards identified by their heading or without an assigned reference", () => {
    expect(inspect('<article class="detail-card"><strong>project:one</strong><dl><dt>Created</dt><dd>today</dd></dl></article><article class="detail-card"><strong>New upload</strong></article>')).toEqual([]);
  });
});
