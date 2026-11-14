export function cardFactLabel(term: Element): string {
  const reference = term.querySelector("[data-reference-label]");
  return reference?.getAttribute("aria-label") ?? term.textContent?.replace(/\s+/g, " ").trim() ?? "";
}

/** Check each card's reference metadata across fact lists, independently of its displayed caption. */
export function cardReferenceOrderViolations(root: ParentNode): string[] {
  return [...root.querySelectorAll(".detail-card")].flatMap(card => {
    const terms = [...card.querySelectorAll("dt")]
      .filter(term => term.closest(".detail-card") === card);
    const reference = terms.findIndex(term => term.querySelector("[data-reference-label]") !== null);
    if (reference <= 0) return [];
    const column = card.closest("[data-workspace-column]")?.getAttribute("data-workspace-column");
    const title = card.querySelector("strong")?.textContent?.trim() ?? "Card";
    return [`${column === undefined || column === null ? "" : `${column}: `}${title}: Reference follows ${terms.slice(0, reference).map(cardFactLabel).join(", ")}`];
  });
}
