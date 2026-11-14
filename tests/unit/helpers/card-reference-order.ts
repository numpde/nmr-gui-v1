export function cardFactLabel(term: Element): string {
  const label = term.textContent?.replace(/\s+/g, " ").trim();
  return label || term.nextElementSibling?.getAttribute("aria-label") || "";
}

/** Check each card's reference metadata across fact lists, independently of its displayed caption. */
export function cardReferenceOrderViolations(root: ParentNode): string[] {
  return [...root.querySelectorAll(".detail-card")].flatMap(card => {
    const terms = [...card.querySelectorAll("dt")]
      .filter(term => term.closest(".detail-card") === card);
    const reference = terms.findIndex(term => term.nextElementSibling?.getAttribute("aria-label") === "Reference");
    if (reference <= 0) return [];
    const column = card.closest("[data-workspace-column]")?.getAttribute("data-workspace-column");
    const title = card.querySelector("strong")?.textContent?.trim() ?? "Card";
    return [`${column === undefined || column === null ? "" : `${column}: `}${title}: Reference follows ${terms.slice(0, reference).map(cardFactLabel).join(", ")}`];
  });
}
