import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPublishedStateController } from "../../../src/ui/published-state-controller";
import { createRefreshableResource, type RefreshResourceSource, type RefreshWatchCompletion } from "../../../src/features/workspace/refreshable-resource";
import { resourceRecords, sameResourceValue, type ResourceObservation } from "../../../src/features/workspace/resource-observation";

type RecordValue = { id: string; value: number };
const scope = { credentialRevision: 1, projectRef: "project:a" };
const records = (items: readonly RecordValue[], complete = true) => resourceRecords(items, item => item.id, complete);

function setup(observation: ResourceObservation | undefined = records([{ id: "a", value: 1 }]), watchCompletion: RefreshWatchCompletion = "change") {
  const source = createPublishedStateController<ReturnType<RefreshResourceSource["read"]>>({ scope, observation });
  const refresh = vi.fn();
  const resource = createRefreshableResource({ watchCompletion, read: source.read, subscribe: source.subscribe, refresh });
  return { source, refresh, resource };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(0);
  vi.spyOn(performance, "now").mockImplementation(() => Date.now());
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe("refreshable resource", () => {
  it.each(["manual", "automatic"])("shares one fixed session when %s starts first", (first) => {
    const { resource } = setup();
    const manual = () => { resource.refresh(); resource.watch(); };
    if (first === "manual") manual(); else resource.startWatch();
    const initial = resource.read();
    vi.advanceTimersByTime(1_000);
    if (first === "manual") resource.startWatch(); else manual();
    expect(resource.read()).toBe(initial);
    expect(vi.getTimerCount()).toBe(1);
    resource.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("starts an automatic watch immediately and coalesces without renewing its deadline", () => {
    const { resource, refresh } = setup();
    resource.startWatch();
    expect(refresh).toHaveBeenCalledOnce();
    const initial = resource.read();
    vi.advanceTimersByTime(15_000);
    resource.startWatch();
    expect(resource.read()).toEqual(initial);
    vi.advanceTimersByTime(45_000);
    expect(refresh).toHaveBeenCalledTimes(6);
    expect(resource.read().status).toBe("idle");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("observes synchronous automatic arrival and releases its timers on disposal", () => {
    const { resource, source } = setup();
    const refresh = vi.fn(() => source.publish({ scope, observation: records([{ id: "a", value: 2 }]) }));
    const watched = createRefreshableResource({ watchCompletion: "change", ...source, refresh });
    watched.startWatch();
    expect(watched.read().status).toBe("idle");
    watched.dispose();
    vi.advanceTimersByTime(120_000);
    expect(refresh).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
    resource.dispose();
  });

  it("keeps one timer when a synchronous producer replaces its watch", () => {
    const source = setup();
    let restarted = false;
    const refresh = vi.fn(() => {
      if (restarted) return;
      restarted = true;
      resource.stop();
      resource.startWatch();
    });
    const resource = createRefreshableResource({ watchCompletion: "change", ...source.source, refresh });
    resource.startWatch();
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(10_000);
    expect(refresh).toHaveBeenCalledTimes(3);
    resource.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("honors a stop during watch publication and remains bounded if dispatch throws", () => {
    const stopped = setup();
    stopped.resource.subscribe(() => {
      if (stopped.resource.read().status === "watching") stopped.resource.stop();
    });
    stopped.resource.startWatch();
    expect(stopped.refresh).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    const source = setup();
    const resource = createRefreshableResource({ watchCompletion: "change", ...source.source, refresh: () => { throw new Error("dispatch failed"); } });
    expect(() => resource.startWatch()).toThrow("dispatch failed");
    expect(vi.getTimerCount()).toBe(1);
    resource.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });
  it("keeps a single activation one-shot and releases its arm window", () => {
    const { resource, refresh } = setup();
    resource.refresh();
    expect(resource.read().status).toBe("arming");
    vi.advanceTimersByTime(60_000);
    expect(refresh).toHaveBeenCalledOnce();
    expect(resource.read().status).toBe("idle");
  });

  it("requests every ten seconds and expires independently of read completion", () => {
    const { resource, refresh } = setup();
    resource.refresh();
    resource.watch();
    vi.advanceTimersByTime(9_999);
    expect(refresh).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(1);
    expect(refresh).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(50_000);
    expect(refresh).toHaveBeenCalledTimes(6);
    expect(resource.read().status).toBe("idle");
    vi.advanceTimersByTime(60_000);
    expect(refresh).toHaveBeenCalledTimes(6);
  });

  it("stops on accepted data from another producer, never on loading or equal allocations", () => {
    const { resource, source, refresh } = setup();
    resource.refresh(); resource.watch();
    source.publish({ scope: { ...scope }, observation: undefined });
    source.publish({ scope: { ...scope }, observation: records([{ value: 1, id: "a" }]) });
    expect(resource.read().status).toBe("watching");
    source.publish({ scope, observation: records([{ id: "a", value: 2 }]) });
    expect(resource.read().status).toBe("idle");
    vi.advanceTimersByTime(60_000);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("observes arrival during the first request before a second activation", () => {
    const { resource, source, refresh } = setup();
    resource.refresh();
    source.publish({ scope, observation: records([{ id: "a", value: 2 }]) });
    resource.watch();
    expect(resource.read().status).toBe("idle");
    vi.advanceTimersByTime(60_000);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("retains comparison coverage when refresh returns only page one", () => {
    const { resource, source } = setup(records([{ id: "a", value: 1 }, { id: "b", value: 1 }], false));
    resource.refresh(); resource.watch();
    source.publish({ scope, observation: records([{ id: "a", value: 1 }], false) });
    expect(resource.read().status).toBe("watching");
    source.publish({ scope, observation: records([{ id: "a", value: 1 }, { id: "b", value: 2 }], false) });
    expect(resource.read().status).toBe("idle");
  });

  it("recognizes proved disappearance but not an initially empty response as arrival", () => {
    const known = setup();
    known.resource.refresh(); known.resource.watch();
    known.source.publish({ scope, observation: records([]) });
    expect(known.resource.read().status).toBe("idle");
    const unknown = setup();
    unknown.source.publish({ scope, observation: undefined });
    unknown.resource.refresh(); unknown.resource.watch();
    unknown.source.publish({ scope, observation: records([]) });
    expect(unknown.resource.read().status).toBe("watching");
    unknown.resource.dispose();
  });

  it.each(["scope", "stop", "dispose"] as const)("cleans up on %s and cannot be rearmed by late data", (reason) => {
    const { resource, source, refresh } = setup();
    resource.refresh(); resource.watch();
    if (reason === "scope") source.publish({ scope: { ...scope, credentialRevision: 2 }, observation: undefined });
    else if (reason === "stop") resource.stop();
    else resource.dispose();
    source.publish({ scope, observation: records([{ id: "a", value: 2 }]) });
    resource.watch();
    vi.advanceTimersByTime(60_000);
    expect(resource.read().status).toBe("idle");
    expect(refresh).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("compares deeply nested accepted JSON without using the JavaScript call stack", () => {
    let left: unknown = 1; let right: unknown = 1;
    for (let depth = 0; depth < 20_000; depth += 1) { left = [left]; right = [right]; }
    expect(sameResourceValue(left, right)).toBe(true);
  });

  it("does not arm after the activation deadline when the timer callback is delayed", () => {
    const { resource, refresh } = setup();
    resource.refresh();
    vi.setSystemTime(501);
    resource.watch();
    expect(resource.read().status).toBe("idle");
    vi.advanceTimersByTime(60_000);
    expect(refresh).toHaveBeenCalledOnce();
  });
  it("recognizes a confirmed removal even when the list has more pages", () => {
    const { resource, source } = setup(records([{ id: "a", value: 1 }], false));
    resource.refresh(); resource.watch();
    source.publish({ scope, observation: { ...records([], false), removed: new Set(["a"]) } });
    expect(resource.read().status).toBe("idle");
  });

  it("does not start a polling request if observation crosses the deadline", () => {
    const source = setup();
    const read = vi.fn(source.source.read);
    const resource = createRefreshableResource({ watchCompletion: "change", read, subscribe: source.source.subscribe, refresh: source.refresh });
    resource.refresh(); resource.watch();
    read.mockImplementation(() => { vi.setSystemTime(60_001); return source.source.read(); });
    vi.advanceTimersByTime(10_000);
    expect(source.refresh).toHaveBeenCalledOnce();
    expect(resource.read().status).toBe("idle");
  });

  it("gives confirmed removal precedence over a retained stale record", () => {
    const baseline = { ...records([{ id: "a", value: 1 }]), removed: new Set(["a"]) };
    const { resource, source } = setup(baseline);
    resource.refresh(); resource.watch();
    source.publish({ scope, observation: { ...records([]), removed: new Set(["a"]) } });
    expect(resource.read().status).toBe("watching");
    source.publish({ scope, observation: records([{ id: "a", value: 1 }]) });
    expect(resource.read().status).toBe("idle");
  });

  it("treats a manual activation after a delayed expiry as a new one-shot refresh", () => {
    const { resource, refresh } = setup();
    resource.refresh(); resource.watch();
    vi.setSystemTime(60_001);
    resource.refresh();
    expect(resource.read().status).toBe("arming");
    expect(refresh).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(60_000);
    expect(resource.read().status).toBe("idle");
    expect(refresh).toHaveBeenCalledTimes(2);
  });

});

it.each(["manual", "automatic"])("keeps a %s deadline watch through generated changes with one fixed timer", first => {
  const { resource, source, refresh } = setup(undefined, "deadline");
  if (first === "manual") { resource.refresh(); resource.watch(); } else resource.startWatch();
  const watching = resource.read();
  for (let second = 1; second < 60; second++) {
    vi.advanceTimersByTime(1000);
    source.publish({ scope, observation: records([{ id: `item-${second}`, value: second }], second % 2 === 0) });
    resource.startWatch();
    expect(resource.read()).toEqual(watching);
    expect(vi.getTimerCount()).toBe(1);
  }
  vi.advanceTimersByTime(1000);
  expect(resource.read().status).toBe("idle");
  expect(refresh).toHaveBeenCalledTimes(6);
  vi.advanceTimersByTime(120_000);
  expect(refresh).toHaveBeenCalledTimes(6);
  expect(vi.getTimerCount()).toBe(0);
});

it.each(["scope", "stop", "dispose"] as const)("cancels a deadline watch on %s", reason => {
  const { resource, source, refresh } = setup(undefined, "deadline");
  resource.startWatch();
  if (reason === "scope") source.publish({ scope: { ...scope, credentialRevision: 2 }, observation: undefined });
  else resource[reason]();
  vi.advanceTimersByTime(120_000);
  expect(resource.read().status).toBe("idle");
  expect(refresh).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

it("still settles a one-shot read on changed data for deadline-watch resources", () => {
  const { resource, source, refresh } = setup(undefined, "deadline");
  resource.refresh();
  source.publish({ scope, observation: records([{ id: "a", value: 2 }]) });
  expect(resource.read().status).toBe("idle");
  vi.advanceTimersByTime(120_000);
  expect(refresh).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});
