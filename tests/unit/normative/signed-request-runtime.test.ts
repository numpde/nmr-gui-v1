import { describe, expect, it, vi } from "vitest";
import {
  developerRequestSnapshot,
  type DeveloperSnapshot
} from "../../../src/features/workspace/developer-request-evidence";
import {
  createSignedRequestRuntime,
  type SignedRequestRun
} from "../../../src/features/workspace/signed-request-runtime";
import type { Rfc9421SignedRequest } from "../../../src/auth/rfc9421-signing";
import type { SignedRequestOwner } from "../../../src/features/workspace/request-lifetime";

function snapshot<Owner extends SignedRequestOwner>(owner: Owner) {
  return developerRequestSnapshot({
    owner,
    method: "GET",
    url: "https://api.example.test/jobs",
    headers: {},
    secrets: []
  });
}

function signed(): Rfc9421SignedRequest<"GET", undefined> {
  return {
    method: "GET",
    url: "https://api.example.test/jobs",
    headers: {},
  } as unknown as Rfc9421SignedRequest<"GET", undefined>;
}

function settled<Owner extends SignedRequestOwner>(owner: Owner) {
  return {
    ...snapshot(owner),
    outcome: { kind: "response", status: 200 }
  } as DeveloperSnapshot<Owner>;
}

describe("signed request runtime", () => {
  it("supersedes same-owner requests while keeping other owners independent", () => {
    const runtime = createSignedRequestRuntime();
    const first = runtime.begin("job-list");
    const other = runtime.begin("result-list");
    const second = runtime.begin("job-list");

    expect(first.lease.signal.aborted).toBe(true);
    expect(runtime.isCurrent(first)).toBe(false);
    expect(runtime.isCurrent(other)).toBe(true);
    expect(second.requestRunId).toBeGreaterThan(other.requestRunId);
  });

  it("keeps request-run IDs globally monotonic and release generation-current", () => {
    const runtime = createSignedRequestRuntime();
    const first = runtime.begin("job-list");
    runtime.release(first);

    expect(runtime.isCurrent(first)).toBe(true);
    expect(runtime.begin("result-list").requestRunId).toBe(
      first.requestRunId + 1
    );
  });

  it("publishes handoff once and settles the same history entry", () => {
    const runtime = createSignedRequestRuntime();
    const request = runtime.begin("job-create");

    expect(runtime.publishHandoff(snapshot("job-create"), request)).toBe(true);
    expect(runtime.readHistory()).toHaveLength(1);
    expect(runtime.publishSettlement(settled("job-create"), request)).toBe(true);
    expect(runtime.readHistory()).toHaveLength(1);
    expect(runtime.readHistory()[0]!.snapshot.outcome).toEqual({
      kind: "response",
      status: 200
    });
  });

  it("records stopped-waiting on abort, including an already-aborted handoff", () => {
    const runtime = createSignedRequestRuntime();
    const request = runtime.begin("job-create");
    runtime.publishHandoff(snapshot("job-create"), request);
    runtime.cancel("job-create");
    expect(runtime.readHistory()[0]!.snapshot.outcome).toMatchObject({
      cause: "stopped-waiting"
    });

    const alreadyAborted = runtime.begin("job-create");
    runtime.cancel("job-create");
    runtime.publishHandoff(snapshot("job-create"), alreadyAborted);
    expect(runtime.readHistory()).toHaveLength(1);
    expect(runtime.isCurrent(alreadyAborted)).toBe(false);
  });

  it.each([
    "job-create",
    "job-cancellation",
    "job-description-update",
    "job-provider-selection-update"
  ] as const)("preserves mutation uncertainty for %s", (owner) => {
    const runtime = createSignedRequestRuntime();
    const request = runtime.begin(owner);

    runtime.publishHandoff(snapshot(owner), request);
    runtime.cancel(owner);

    expect(runtime.readHistory()[0]!.snapshot.outcome).toEqual({
      kind: "client",
      cause: "stopped-waiting",
      message: "The GUI stopped waiting before the API confirmed whether this mutation was accepted."
    });
  });

  it("keeps non-mutation stopped-waiting evidence distinct", () => {
    const runtime = createSignedRequestRuntime();
    const request = runtime.begin("job-list");

    runtime.publishHandoff(snapshot("job-list"), request);
    runtime.cancel("job-list");

    expect(runtime.readHistory()[0]!.snapshot.outcome).toEqual({
      kind: "client",
      cause: "stopped-waiting",
      message: "The GUI stopped waiting for this request."
    });
  });

  it("records an abort triggered synchronously by handoff publication", () => {
    const runtime = createSignedRequestRuntime();
    const request = runtime.begin("job-cancellation");
    let cancelled = false;
    runtime.subscribe(() => {
      if (cancelled) return;
      cancelled = true;
      runtime.cancel("job-cancellation");
    });

    expect(runtime.publishHandoff(snapshot("job-cancellation"), request)).toBe(
      true
    );

    expect(runtime.isCurrent(request)).toBe(false);
    expect(runtime.readHistory()[0]!.snapshot.outcome).toEqual({
      kind: "client",
      cause: "stopped-waiting",
      message: "The GUI stopped waiting before the API confirmed whether this mutation was accepted."
    });
  });

  it("does not overwrite an outcome or admit stale evidence", () => {
    const runtime = createSignedRequestRuntime();
    const request = runtime.begin("job-create");
    runtime.publishHandoff(snapshot("job-create"), request);
    runtime.publishSettlement(settled("job-create"), request);
    let notifications = 0;
    runtime.subscribe(() => notifications++);
    runtime.cancel("job-create");

    expect(notifications).toBe(0);
    expect(runtime.publishHandoff(snapshot("job-create"), request)).toBe(false);
    expect(runtime.publishSettlement(settled("job-create"), request)).toBe(false);
    expect(runtime.readHistory()[0]!.snapshot.outcome).toEqual({
      kind: "response",
      status: 200
    });
  });

  it("does not create evidence when read preparation fails", async () => {
    const runtime = createSignedRequestRuntime();
    const request = runtime.begin("job-list");
    const fail = vi.fn();

    await runtime.executeRead({
      request,
      renderSecrets: [],
      prepare: async () => { throw new Error("prepare"); },
      invoke: async () => ({ ok: true }),
      accept: () => ({}),
      fail
    });

    expect(fail).toHaveBeenCalledWith("preparation", expect.any(Error));
    expect(runtime.readHistory()).toEqual([]);
  });

  it("freezes render secrets before preparation and keeps them out of invoke", async () => {
    const runtime = createSignedRequestRuntime();
    const request = runtime.begin("job-list");
    const renderSecrets = ["project:original"];
    const accept = vi.fn(
      (_result: { ok: boolean }, evidenceSecrets: readonly string[]) => {
        expect(evidenceSecrets).toEqual(["project:original"]);
        return {};
      }
    );

    await runtime.executeRead({
      request,
      renderSecrets,
      prepare: async () => {
        renderSecrets[0] = "project:changed";
        return signed();
      },
      invoke: async (signedRequest, signal) => {
        expect(signedRequest).toEqual(signed());
        expect(signal).toBe(request.lease.signal);
        return { ok: true };
      },
      accept,
      fail: vi.fn()
    });

    expect(accept).toHaveBeenCalledOnce();
  });

  it("publishes port and response-processing failures after handoff", async () => {
    const runtime = createSignedRequestRuntime();
    const portRequest = runtime.begin("job-list");
    const portFail = vi.fn();
    await runtime.executeRead({
      request: portRequest,
      renderSecrets: [],
      prepare: async () => signed(),
      invoke: async () => { throw new Error("port"); },
      accept: () => ({}),
      fail: portFail
    });
    expect(portFail).toHaveBeenCalledWith("port", expect.any(Error));
    expect(runtime.readHistory()[0]!.snapshot.outcome).toMatchObject({
      cause: "port-failure"
    });

    const responseRequest = runtime.begin("result-list");
    const responseFail = vi.fn();
    await runtime.executeRead({
      request: responseRequest,
      renderSecrets: [],
      prepare: async () => signed(),
      invoke: async () => ({ ok: true }),
      accept: () => { throw new Error("interpret"); },
      fail: responseFail
    });
    expect(responseFail).toHaveBeenCalledWith(
      "response-processing",
      expect.any(Error)
    );
    expect(runtime.readHistory()[0]!.snapshot.outcome).toMatchObject({
      cause: "response-processing-failure"
    });
  });

  it("suppresses stale leases and false ownership in every read callback", async () => {
    const runtime = createSignedRequestRuntime();
    const stale = runtime.begin("job-list");
    runtime.begin("job-list");
    const staleFail = vi.fn();
    await runtime.executeRead({
      request: stale,
      renderSecrets: [],
      prepare: async () => signed(),
      invoke: async () => ({ ok: true }),
      accept: () => ({}),
      fail: staleFail
    });
    expect(staleFail).not.toHaveBeenCalled();
    expect(runtime.readHistory()).toEqual([]);

    const owned = runtime.begin("result-list");
    const ownedFail = vi.fn();
    await runtime.executeRead({
      request: owned,
      renderSecrets: [],
      prepare: async () => signed(),
      invoke: async () => { throw new Error("port"); },
      ownsRequest: () => false,
      accept: () => ({}),
      fail: ownedFail
    });
    expect(ownedFail).not.toHaveBeenCalled();
    expect(runtime.readHistory()).toEqual([]);
  });

  it("releases every read request without invalidating its generation", async () => {
    const runtime = createSignedRequestRuntime();
    const requests: SignedRequestRun<"job-list">[] = [];
    const prepare = async () => signed();
    const invoke = async () => ({ ok: true });

    requests.push(runtime.begin("job-list"));
    await runtime.executeRead({
      request: requests[0]!, renderSecrets: [], prepare, invoke, accept: () => ({}), fail: vi.fn()
    });
    expect(runtime.isCurrent(requests[0]!)).toBe(true);

    const failed = runtime.begin("job-list");
    await runtime.executeRead({
      request: failed,
      renderSecrets: [],
      prepare: async () => { throw new Error("prepare"); },
      invoke,
      accept: () => ({}),
      fail: vi.fn()
    });
    expect(runtime.isCurrent(failed)).toBe(true);
  });

  it("holds fast read settlement until its configured minimum duration", async () => {
    vi.useFakeTimers();
    try {
      const runtime = createSignedRequestRuntime(undefined, 300);
      const request = runtime.begin("job-list");
      const accept = vi.fn(() => ({}));
      const execution = runtime.executeRead({
        request,
        renderSecrets: [],
        prepare: async () => signed(),
        invoke: async () => ({ ok: true }),
        accept,
        fail: vi.fn()
      });

      await Promise.resolve();
      await Promise.resolve();
      expect(accept).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(299);
      expect(accept).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      await execution;
      expect(accept).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });
});
