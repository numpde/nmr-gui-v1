import { initTheme } from "../../ui/theme";
import { formatRelativeTime } from "../relative-time-format";

initTheme();

const updatedAt = document.querySelector<HTMLTimeElement>(".provider-updated time")!;
const relativeUpdatedAt = document.querySelector<HTMLElement>(".provider-updated-relative")!;

function refreshUpdatedAt(): void {
  relativeUpdatedAt.textContent = `(${formatRelativeTime(updatedAt.dateTime, Date.now())})`;
}

refreshUpdatedAt();
window.setInterval(() => {
  if (document.visibilityState === "visible") refreshUpdatedAt();
}, 30_000);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") refreshUpdatedAt();
});
