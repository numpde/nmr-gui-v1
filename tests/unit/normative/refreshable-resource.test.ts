import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPublishedStateController } from "../../../src/ui/published-state-controller";
import { createRefreshableResource, type RefreshResourceSource } from "../../../src/features/workspace/refreshable-resource";
import { resourceRecords, sameResourceValue, type ResourceObservation } from "../../../src/features/workspace/resource-observation";

type RecordValue = { id: string; value: number };
const scope = { credentialRevision: 1, projectRef: "project:a" };
const records = (items: readonly RecordValue[], complete = true) => resourceRecords(items, item => item.id, complete);

function setup(observation: ResourceObservation | undefined = records([{ id: "a", value: 1 }])) {
  const source = createPublishedStateController<ReturnType<RefreshResourceSource["read"]>>({ scope, observation });
  const refresh = vi.fn();
  const resource = createRefreshableResource({ read: source.read, subscribe: source.subscribe, refresh });
  return { source, refresh, resource };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(0);
  vi.spyOn(performance, "now").mockImplementation(() => Date.now());
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe("refreshable resource", () => {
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

  it.each(["scope", "stop", "dispose"])("cleans up on %s and cannot be rearmed by late data", (reason) => {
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
    const resource = createRefreshableResource({ read, subscribe: source.source.subscribe, refresh: source.refresh });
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
