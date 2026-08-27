const destinationByIntent = {
  "user-selected": "projects",
  "project-selected": "analyses",
  "analysis-selected": "providers",
  "job-selected": "job-details",
  "job-draft-opened": "job-details",
  "provider-selection-edit-started": "providers"
} as const;

export type WorkspaceColumnNavigationIntent = keyof typeof destinationByIntent;

const VISIBILITY_TOLERANCE_PX = 1;

export function revealWorkspaceColumn(
  viewport: HTMLElement,
  intent: WorkspaceColumnNavigationIntent
): void {
  const destination = viewport.querySelector<HTMLElement>(
    `[data-workspace-column="${destinationByIntent[intent]}"]`
  );
  if (destination === null) return;

  const viewportRect = viewport.getBoundingClientRect();
  const destinationRect = destination.getBoundingClientRect();
  const visibleStart = viewportRect.left;
  const visibleEnd = visibleStart + viewport.clientWidth;
  const destinationFits =
    destinationRect.width <= viewport.clientWidth + VISIBILITY_TOLERANCE_PX;
  const destinationIsFullyVisible =
    destinationRect.left >= visibleStart - VISIBILITY_TOLERANCE_PX &&
    destinationRect.right <= visibleEnd + VISIBILITY_TOLERANCE_PX;
  if (destinationFits && destinationIsFullyVisible) return;

  const delta = destinationFits
    ? destinationRect.left + destinationRect.width / 2 -
      (visibleStart + viewport.clientWidth / 2)
    : destinationRect.left - visibleStart;
  const maximumScrollLeft = Math.max(
    0,
    viewport.scrollWidth - viewport.clientWidth
  );
  const left = Math.max(
    0,
    Math.min(maximumScrollLeft, viewport.scrollLeft + delta)
  );
  if (Math.abs(left - viewport.scrollLeft) < VISIBILITY_TOLERANCE_PX) return;

  viewport.scrollTo({
    left,
    behavior: "auto"
  });
}
