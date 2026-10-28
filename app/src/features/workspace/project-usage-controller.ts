/** Owns accepted Project usage separately from an in-flight refresh of that snapshot. */
import type { ProjectUsage } from "../../api/project-usage";
import { createPublishedStateController } from "../../ui/published-state-controller";
import { sameProjectRequestScope, type ProjectRequestScope } from "./project-request-scope";
import { reconcileResourceValue } from "./resource-revalidation";
import type { DiscoveryAttemptFailure } from "./discovery-failure";

type UsageAttempt = Readonly<{ scope: ProjectRequestScope }>;
export type ProjectUsageState =
  | Readonly<{ status: "idle" }>
  | Readonly<{ status: "running"; scope: ProjectRequestScope; usage?: undefined }>
  | Readonly<{ status: "success"; scope: ProjectRequestScope; usage: ProjectUsage }>
  | Readonly<{ status: "error"; scope: ProjectRequestScope; usage?: ProjectUsage; message: string }>;

export function createProjectUsageController() {
  const state = createPublishedStateController<ProjectUsageState>({ status: "idle" });
  let pending: UsageAttempt | undefined;
  function owns(attempt: UsageAttempt, scope: ProjectRequestScope | undefined): boolean {
    return pending === attempt && scope !== undefined && sameProjectRequestScope(attempt.scope, scope);
  }
  return {
    read: state.read, subscribe: state.subscribe, owns,
    begin(scope: ProjectRequestScope): UsageAttempt | undefined {
      if (pending !== undefined && sameProjectRequestScope(pending.scope, scope)) return;
      const attempt: UsageAttempt = { scope };
      pending = attempt;
      const current = state.read();
      if (current.status === "idle" || !sameProjectRequestScope(current.scope, scope) || current.usage === undefined) {
        state.publish({ status: "running", scope });
      }
      return attempt;
    },
    complete(attempt: UsageAttempt, scope: ProjectRequestScope | undefined,
      result: { status: "success"; response: ProjectUsage } | DiscoveryAttemptFailure): void {
      if (!owns(attempt, scope)) return;
      pending = undefined;
      const current = state.read();
      const previous = current.status !== "idle" && sameProjectRequestScope(current.scope, attempt.scope)
        ? current.usage : undefined;
      if (result.status === "success") {
        const resources = previous === undefined ? result.response.resources
          : reconcileResourceValue(previous.resources, result.response.resources);
        // A newer observation time alone does not replace the displayed snapshot.
        if (previous !== undefined && resources === previous.resources && current.status === "success") return;
        state.publish({ status: "success", scope: attempt.scope,
          usage: previous !== undefined && resources === previous.resources ? previous : { ...result.response, resources } });
      } else {
        state.publish({ status: "error", scope: attempt.scope,
          ...(previous === undefined ? {} : { usage: previous }),
          message: "message" in result ? result.message : result.title });
      }
    },
    reset: () => { pending = undefined; state.publish({ status: "idle" }); }
  };
}
export type ProjectUsageController = ReturnType<typeof createProjectUsageController>;
