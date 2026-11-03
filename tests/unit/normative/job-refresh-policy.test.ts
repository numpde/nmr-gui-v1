import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { applyJobRefreshEvent, JOB_REFRESH_RULES, type JobRefreshEvent } from "../../../src/features/workspace/job-refresh-policy";
import { createRefreshableResource } from "../../../src/features/workspace/refreshable-resource";
import { createPublishedStateController } from "../../../src/ui/published-state-controller";
import { resourceRecords } from "../../../src/features/workspace/resource-observation";
import { jobSelectionTarget } from "../../../src/features/workspace/job-request-scope";
import { requireJobRef } from "../../../src/api/job-ref";
import { principalRef, projectRef } from "../helpers/public-api-refs";
import { startSelectedJobLoad } from "../../../src/features/workspace/coordinators/selected-job-load-coordinator";

const scope = { apiOrigin: "https://api.example.test", credentialRevision: 1,
  principalRef: principalRef("principal:a"), projectRef: projectRef("project:a") };
const target = jobSelectionTarget(scope, requireJobRef("test", "job:a"));
const event = (kind: JobRefreshEvent["kind"]): JobRefreshEvent => ({ kind, target });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(0);
  vi.spyOn(performance, "now").mockImplementation(() => Date.now());
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

function harness() {
  let selected = target;
  const make = () => {
    const source = createPublishedStateController({ scope, observation: resourceRecords([{ id: "a", value: 1 }], x => x.id, true) });
    const refresh = vi.fn();
    return { source, refresh, resource: createRefreshableResource({ ...source, refresh }) };
  };
  const attempts = make(); const results = make();
  return { attempts, results, select: (next: typeof target) => { selected = next; },
    dispatch: (next: JobRefreshEvent) => applyJobRefreshEvent(next, {
      readSelectedJobTarget: () => selected, resources: { attempts: attempts.resource, results: results.resource }
    }),
    dispose: () => { attempts.resource.dispose(); results.resource.dispose(); }
  };
}

it.each([["job-submitted", "attempts"], ["job-activated", "attempts"], ["attempts-changed", "results"]] as const)("routes %s to %s exclusively", (kind, destination) => {
  const h = harness();
  h.dispatch(event(kind));
  expect(h[destination].refresh).toHaveBeenCalledOnce();
  expect(h[destination === "attempts" ? "results" : "attempts"].refresh).not.toHaveBeenCalled();
  h.dispose();
  expect(vi.getTimerCount()).toBe(0);
});

it("rejects a stale event even after navigating back to the same Job", () => {
  const h = harness();
  h.select(jobSelectionTarget(scope, target.selection));
  for (const kind of Object.keys(JOB_REFRESH_RULES)) h.dispatch(event(kind as JobRefreshEvent["kind"]));
  expect(h.attempts.refresh).not.toHaveBeenCalled();
  expect(h.results.refresh).not.toHaveBeenCalled();
  h.dispose();
});

it("has no feedback under generated Result publications and repeated events", () => {
  const h = harness();
  h.dispatch(event("job-activated"));
  h.attempts.source.publish({ scope, observation: resourceRecords([{ id: "a", value: 2 }], x => x.id, true) });
  h.dispatch(event("attempts-changed"));
  let seed = 715;
  for (let step = 0; step < 256; step += 1) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    if (seed % 3 === 0) h.dispatch(event("attempts-changed"));
    else h.results.source.publish({ scope, observation: resourceRecords([{ id: "a", value: seed }], x => x.id, true) });
    vi.advanceTimersByTime(seed % 1000);
    expect(h.attempts.refresh).toHaveBeenCalledOnce();
  }
  h.dispose();
  vi.advanceTimersByTime(120_000);
  expect(h.attempts.refresh).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

it("uses the initial sequential Result read while manual refresh admission is blocked", async () => {
  let pending = false;
  let attemptRunning = false;
  const resultRead = vi.fn(async () => {
    expect(attemptRunning).toBe(false);
  });
  const source = createPublishedStateController({ scope, observation: undefined });
  const results = createRefreshableResource({ ...source, refresh: () => {
    if (!pending) void resultRead();
  } });
  const attempts = { startWatch: vi.fn() };
  const state = { generation: 0, settlement: Promise.resolve() };
  startSelectedJobLoad({ state, candidate: null,
    readCurrentJobScope: () => ({ ...scope, jobRef: target.selection }),
    publishPendingScope: next => { pending = next !== undefined; },
    readDetails: async () => {}, refreshProviderSelection: async () => {}, refreshUploadSelection: async () => {},
    refreshAttempts: async () => {
      attemptRunning = true;
      await Promise.resolve();
      attemptRunning = false;
      applyJobRefreshEvent(event("attempts-changed"), { readSelectedJobTarget: () => target, resources: { attempts, results } });
      expect(resultRead).not.toHaveBeenCalled();
    },
    refreshResults: resultRead
  });
  await state.settlement;
  expect(resultRead).toHaveBeenCalledOnce();
  expect(results.read().status).toBe("watching");
  vi.advanceTimersByTime(10_000);
  expect(resultRead).toHaveBeenCalledTimes(2);
  expect(attempts.startWatch).not.toHaveBeenCalled();
  results.dispose();
  expect(vi.getTimerCount()).toBe(0);
});
