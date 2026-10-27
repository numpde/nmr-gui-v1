/** Names whether a progressive disclosure will reveal more content or collapse it. */
export function progressiveDisclosureLabel(hasMore: boolean, label: string): string {
  return `${hasMore ? "Show more" : "Show less"} of ${label}`;
}
