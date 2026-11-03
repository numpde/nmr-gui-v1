import type { JobSelectionTarget } from "./job-request-scope";
import type { RefreshableResource } from "./refreshable-resource";

/** Accepted semantic events are the only automatic edges; Results have no outgoing edge. */
export const JOB_REFRESH_RULES = Object.freeze({
  "job-submitted": "attempts",
  "job-activated": "attempts",
  "attempts-changed": "results"
} as const);

export type JobRefreshEvent = Readonly<{
  kind: keyof typeof JOB_REFRESH_RULES;
  target: JobSelectionTarget;
}>;

export function applyJobRefreshEvent(event: JobRefreshEvent, ports: Readonly<{
  readSelectedJobTarget: () => JobSelectionTarget | undefined;
  resources: Readonly<Record<"attempts" | "results", Pick<RefreshableResource, "startWatch">>>;
}>): void {
  if (ports.readSelectedJobTarget() !== event.target) return;
  ports.resources[JOB_REFRESH_RULES[event.kind]].startWatch();
}
