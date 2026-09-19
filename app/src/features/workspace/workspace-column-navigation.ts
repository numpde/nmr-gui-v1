const destinationByIntent = {
  "user-selected": "projects",
  "project-selected": "analyses",
  "analysis-selected": "providers",
  "upload-selected": "upload-details",
  "upload-draft-opened": "upload-details",
  "job-selected": "job-details",
  "job-draft-opened": "job-details",
  "provider-selection-edit-started": "providers",
  "upload-selection-edit-started": "uploads"
} as const;

export type WorkspaceColumnNavigationIntent = keyof typeof destinationByIntent;

const COLUMN_FIT_TOLERANCE_PX = 1;
type ColumnRevealAlignment = "leading-edge" | "center" | "nearest";

export function workspaceColumnRevealTarget(
  viewport: HTMLElement,
  intent: WorkspaceColumnNavigationIntent
): number | null {
  const destination = viewport.querySelector<HTMLElement>(
    `[data-workspace-column="${destinationByIntent[intent]}"]`
  );
  if (destination === null) return null;
  const viewportRect = viewport.getBoundingClientRect();
  const destinationRect = destination.getBoundingClientRect();
  const visibleRight = viewportRect.left + viewport.clientWidth;
  const destinationIsFullyVisible =
    destinationRect.left >= viewportRect.left - COLUMN_FIT_TOLERANCE_PX &&
    destinationRect.right <= visibleRight + COLUMN_FIT_TOLERANCE_PX;
  if (destinationIsFullyVisible) return null;

  const destinationWidth = destinationRect.width;
  const viewportWidth = viewport.clientWidth;
  const alignment = columnRevealAlignment(viewportWidth, destinationWidth);
  let revealDelta: number;
  if (alignment === "leading-edge") {
    revealDelta = destinationRect.left - viewportRect.left;
  } else if (alignment === "center") {
    revealDelta = destinationRect.left - viewportRect.left +
      (destinationWidth - viewportWidth) / 2;
  } else if (destinationRect.left < viewportRect.left) {
    revealDelta = destinationRect.left - viewportRect.left;
  } else {
    revealDelta = destinationRect.right - visibleRight;
  }
  const unclampedTarget = viewport.scrollLeft + revealDelta;
  const maximumScrollLeft = Math.max(
    0,
    viewport.scrollWidth - viewportWidth
  );
  const target = Math.min(maximumScrollLeft, Math.max(0, unclampedTarget));
  return Math.abs(target - viewport.scrollLeft) <= COLUMN_FIT_TOLERANCE_PX
    ? null
    : target;
}

function columnRevealAlignment(
  viewportWidth: number,
  destinationWidth: number
): ColumnRevealAlignment {
  if (destinationWidth > viewportWidth + COLUMN_FIT_TOLERANCE_PX) {
    return "leading-edge";
  }
  if (destinationWidth * 2 > viewportWidth + COLUMN_FIT_TOLERANCE_PX) {
    return "center";
  }
  return "nearest";
}
