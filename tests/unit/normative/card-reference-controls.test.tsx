// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { DetailCard } from "../../../src/ui/DetailCard";
import { DetailCardContent } from "../../../src/ui/DetailCardContent";
import { DetailCardHeader } from "../../../src/ui/DetailCardHeader";
import { cardReferenceControlViolations } from "../helpers/card-reference-controls";

afterEach(cleanup);
const reference = { value: "entity:one", label: "Entity reference" };
function inspect(markup: string) {
  const root = document.createElement("div");
  root.innerHTML = markup;
  return cardReferenceControlViolations(root);
}

describe("reference controls on any page", () => {
  it("renders every declared identity through the shared header", () => {
    const view = render(<DetailCard reference={reference}><DetailCardContent>
      <DetailCardHeader><strong>Entity</strong></DetailCardHeader>
    </DetailCardContent></DetailCard>);
    expect(cardReferenceControlViolations(view.container)).toEqual([]);
  });

  it("catches a missing control on an unknown future page", () => {
    expect(inspect('<main data-page="new-future-page"><article class="detail-card" data-card-reference="future:one"><strong>Future entity</strong></article></main>'))
      .toEqual(["Future entity: expected one reference control, found 0"]);
  });

  it("does not let a nested card supply its parent's missing control", () => {
    const view = render(<DetailCard reference={reference}><strong>Parent</strong>
      <DetailCard reference={{ value: "entity:two", label: "Child reference" }}>
        <DetailCardHeader><strong>Child</strong></DetailCardHeader>
      </DetailCard>
    </DetailCard>);
    expect(cardReferenceControlViolations(view.container)).toEqual(["Parent: expected one reference control, found 0"]);
  });

  it("rejects duplicate controls, misplaced controls and interactive links", () => {
    const trigger = '<button class="reference-popover__trigger">ID</button>';
    for (const [contents, message] of [
      [`<div class="detail-card-header">${trigger}${trigger}</div>`, "expected one reference control, found 2"],
      [trigger, "reference control is not in its own header"],
      [`<a href="/next"><div class="detail-card-header">${trigger}</div></a>`, "reference control is nested in a link"]
    ]) expect(inspect(`<article class="detail-card" data-card-reference="entity:one"><strong>Entity</strong>${contents}</article>`))
      .toEqual([`Entity: ${message}`]);
  });

  it("does not invent identities or leak parent identity into an unassigned child", () => {
    const view = render(<DetailCard reference={reference}><DetailCardHeader>Parent</DetailCardHeader>
      <DetailCard reference={null}><DetailCardHeader>Unassigned</DetailCardHeader></DetailCard>
    </DetailCard>);
    expect(cardReferenceControlViolations(view.container)).toEqual([]);
  });
});
