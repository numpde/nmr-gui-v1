import { createPublishedStateController } from "../../ui/published-state-controller";
import { resourceDataArrived, sameResourceValue, type ResourceObservation } from "./resource-observation";

export const REFRESH_DOUBLE_ACTIVATION_MS = 500;
const REFRESH_INTERVAL_MS = 10_000;
const REFRESH_WATCH_MS = 60_000;

export type RefreshSessionState =
  | Readonly<{ status: "idle" }>
  | Readonly<{ status: "arming" | "watching"; deadline: number }>;

export type RefreshWatchCompletion = "change" | "deadline";

export type RefreshableResource = Readonly<{
  watchCompletion: RefreshWatchCompletion;
  refresh: () => void;
  watch: () => void;
  startWatch: () => void;
  stop: () => void;
  read: () => RefreshSessionState;
  subscribe: (listener: () => void) => () => void;
  dispose: () => void;
}>;

export type RefreshResourceSource = Readonly<{
  watchCompletion: RefreshWatchCompletion;
  read: () => Readonly<{
    scope: Readonly<Record<string, string | number>> | undefined;
    observation: ResourceObservation | undefined;
  }>;
  subscribe: (listener: () => void) => () => void;
  refresh: () => void;
}>;

/** Observes one scoped resource across every producer; never owns its data or read admission. */
export function createRefreshableResource(source: RefreshResourceSource): RefreshableResource {
  const state = createPublishedStateController<RefreshSessionState>({ status: "idle" });
  let baseline: ReturnType<RefreshResourceSource["read"]> | undefined;
  let disconnect: (() => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let session = 0;

  function stop(): void {
    session += 1;
    baseline = undefined;
    disconnect?.();
    disconnect = undefined;
    clearTimeout(timer);
    timer = undefined;
    if (state.read().status !== "idle") state.publish({ status: "idle" });
  }

  function observe(): void {
    if (baseline === undefined) return;
    const current = source.read();
    // Single refreshes still settle on arrival; sustained progress watches keep their original deadline.
    const changeCompletes = state.read().status !== "watching" || source.watchCompletion === "change";
    if (!sameResourceValue(baseline.scope, current.scope) ||
        changeCompletes && current.observation !== undefined && resourceDataArrived(baseline.observation, current.observation)) {
      stop();
    }
  }

  function refresh(): void {
    const current = state.read();
    if (current.status === "watching" && performance.now() >= current.deadline) stop();
    if (state.read().status !== "watching") {
      stop();
      baseline = source.read();
      if (baseline.scope === undefined) { baseline = undefined; return; }
      state.publish({ status: "arming", deadline: performance.now() + REFRESH_DOUBLE_ACTIVATION_MS });
      disconnect = source.subscribe(observe);
      timer = setTimeout(stop, REFRESH_DOUBLE_ACTIVATION_MS);
    }
    source.refresh();
  }

  function schedule(): void {
    // Schedule before invoking producers so synchronous arrival can cancel the next tick.
    const watching = state.read();
    if (watching.status !== "watching") return;
    timer = setTimeout(tick, Math.min(REFRESH_INTERVAL_MS, watching.deadline - performance.now()));
  }

  function tick(): void {
    const watching = state.read();
    if (watching.status !== "watching") return;
    if (performance.now() >= watching.deadline) { stop(); return; }
    observe();
    if (state.read().status !== "watching") return;
    if (performance.now() >= watching.deadline) { stop(); return; }
    schedule();
    source.refresh();
  }

  function watch(): void {
    const arming = state.read();
    if (arming.status !== "arming") return;
    if (performance.now() >= arming.deadline) { stop(); return; }
    observe();
    if (state.read().status !== "arming") return;
    clearTimeout(timer);
    state.publish({ status: "watching", deadline: performance.now() + REFRESH_WATCH_MS });
    schedule();
  }

  function startWatch(): void {
    const current = state.read();
    if (current.status === "watching" && performance.now() < current.deadline) return;
    // Publishing idle can synchronously replace or stop the session being started.
    const nextSession = session + 1;
    stop();
    if (session !== nextSession || state.read().status !== "idle") return;
    baseline = source.read();
    if (baseline.scope === undefined) { baseline = undefined; return; }
    disconnect = source.subscribe(observe);
    const watching = { status: "watching", deadline: performance.now() + REFRESH_WATCH_MS } as const;
    state.publish(watching);
    observe();
    if (state.read() !== watching) return;
    schedule();
    source.refresh();
  }

  return { watchCompletion: source.watchCompletion, refresh, watch, startWatch, stop, read: state.read, subscribe: state.subscribe, dispose: stop };
}
