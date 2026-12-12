/** Card identity belongs to DetailCard, independently of text and disclosure state. */
export function referenceCard(region, reference) {
  return region.locator(`[data-card-reference=${JSON.stringify(reference)}]`);
}
