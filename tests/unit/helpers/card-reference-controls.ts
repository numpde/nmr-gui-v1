export function cardFactLabel(term: Element): string {
  const label = term.textContent?.replace(/\s+/g, " ").trim();
  return label || term.nextElementSibling?.getAttribute("aria-label") || "";
}

/** Inspect every declared entity card, independently of the page that rendered it. */
export function cardReferenceControlViolations(root: ParentNode): string[] {
  return [...root.querySelectorAll(".detail-card")].flatMap(card => {
    const title = card.querySelector("strong")?.textContent?.trim() ?? "Card";
    const legacy = [...card.querySelectorAll('dd[aria-label="Reference"] .opaque-identifier')]
      .some(value => value.closest(".detail-card") === card);
    if (legacy) return [`${title}: entity reference remains in a fact row`];
    const reference = card.getAttribute("data-card-reference");
    const controls = [...card.querySelectorAll(".reference-popover__trigger")]
      .filter(control => control.closest(".detail-card") === card);
    if (reference === null) return controls.length === 0 ? [] : [`${title}: reference control without a declared identity`];
    if (reference.length === 0) return [`${title}: empty entity reference`];
    if (controls.length !== 1) return [`${title}: expected one reference control, found ${controls.length}`];
    const control = controls[0]!;
    if (control.closest(".detail-card-header")?.closest(".detail-card") !== card) return [`${title}: reference control is not in its own header`];
    if (control.closest("a") !== null) return [`${title}: reference control is nested in a link`];
    return [];
  });
}

export function cardsForReference(root: ParentNode, value: string): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(".detail-card")]
    .filter(card => card.getAttribute("data-card-reference") === value);
}
