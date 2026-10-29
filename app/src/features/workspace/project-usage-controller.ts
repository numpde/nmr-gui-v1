/** Owns Project usage snapshots and the pending read that temporarily mutes retained values. */
import type { ProjectUsage } from "../../api/project-usage";
import { createPublishedStateController } from "../../ui/published-state-controller";
import { sameProjectRequestScope, type ProjectRequestScope } from "./project-request-scope";
import { reconcileResourceValue } from "./resource-revalidation";
import type { DiscoveryAttemptFailure } from "./discovery-failure";

type UsageAttempt = Readonly<{ status: "running"; scope: ProjectRequestScope; usage?: ProjectUsage }>;
export type ProjectUsageState =
  | Readonly<{ status: "idle" }>
  | UsageAttempt
  | Readonly<{ status: "success"; scope: ProjectRequestScope; usage: ProjectUsage }>
  | Readonly<{ status: "error"; scope: ProjectRequestScope; usage?: ProjectUsage; message: string }>;

export function createProjectUsageController() {
  const state = createPublishedStateController<ProjectUsageState>({ status: "idle" });
  function owns(attempt: UsageAttempt, scope: ProjectRequestScope | undefined): boolean {
    return state.read() === attempt && scope !== undefined && sameProjectRequestScope(attempt.scope, scope);
  }
  return {
    read: state.read, subscribe: state.subscribe, owns,
    begin(scope: ProjectRequestScope): UsageAttempt | undefined {
      const current = state.read();
      const same = current.status !== "idle" && sameProjectRequestScope(current.scope, scope);
      if (same && current.status === "running") return;
      const attempt: UsageAttempt = { status: "running", scope,
        ...(same && current.usage !== undefined ? { usage: current.usage } : {}) };
      state.publish(attempt);
      return attempt;
    },
    complete(attempt: UsageAttempt, scope: ProjectRequestScope | undefined,
      result: { status: "success"; response: ProjectUsage } | DiscoveryAttemptFailure): void {
      if (!owns(attempt, scope)) return;
      if (result.status === "success") {
        state.publish({ status: "success", scope: attempt.scope, usage: attempt.usage === undefined ? result.response
          : { ...result.response, resources: reconcileResourceValue(attempt.usage.resources, result.response.resources) } });
      } else {
        state.publish({ ...attempt, status: "error", message: "message" in result ? result.message : result.title });
      }
    },
    reset: () => state.publish({ status: "idle" })
  };
}
export type ProjectUsageController = ReturnType<typeof createProjectUsageController>;
