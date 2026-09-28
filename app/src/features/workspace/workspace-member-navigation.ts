const ARRIVAL_ATTRIBUTE = "data-workspace-member-arrival";
const ARRIVAL_DURATION_MS = 900;
const ARRIVAL_DURATION_PROPERTY = "--workspace-member-arrival-duration";

const activeArrivals = new WeakMap<HTMLElement, number>();

/** Brings a workspace member into view without creating durable URL state. */
export function navigateToWorkspaceMember(destinationId: string): void {
  const destination = document.getElementById(destinationId);
  if (destination === null) return;

  destination.focus({ preventScroll: true });
  destination.scrollIntoView({ block: "nearest", inline: "nearest" });

  const activeArrival = activeArrivals.get(destination);
  if (activeArrival !== undefined) window.clearTimeout(activeArrival);
  if (destination.hasAttribute(ARRIVAL_ATTRIBUTE)) {
    destination.removeAttribute(ARRIVAL_ATTRIBUTE);
    // Reflow lets repeated navigation restart feedback before an earlier flash ends.
    void destination.offsetWidth;
  }
  destination.style.setProperty(ARRIVAL_DURATION_PROPERTY, `${ARRIVAL_DURATION_MS}ms`);
  destination.setAttribute(ARRIVAL_ATTRIBUTE, "");

  const arrival = window.setTimeout(() => {
    if (activeArrivals.get(destination) !== arrival) return;
    activeArrivals.delete(destination);
    destination.removeAttribute(ARRIVAL_ATTRIBUTE);
    destination.style.removeProperty(ARRIVAL_DURATION_PROPERTY);
  }, ARRIVAL_DURATION_MS);
  activeArrivals.set(destination, arrival);
}
