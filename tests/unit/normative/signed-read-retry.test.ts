import { afterEach, describe, expect, it, vi } from "vitest";
import { retryAfterMilliseconds } from "../../../src/api/retry-after";
import { createSignedRequestRuntime } from "../../../src/features/workspace/signed-request-runtime";
import { developerSnapshotFromResult } from "../../../src/features/workspace/developer-request-evidence";
import type { SignedReadFailure } from "../../../src/api/signed-read-failure";
import type { Rfc9421SignedRequest } from "../../../src/auth/rfc9421-signing";

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
const temporary = (httpStatus = 503, retryAfterMs?: number): SignedReadFailure => ({
  status: "problem", httpStatus, problemSource: "fallback",
  problem: { status: httpStatus, title: `HTTP ${httpStatus}`, requestId: "request:retry-test" },
  ...(retryAfterMs === undefined ? {} : { retryAfterMs })
});
const success = { status: "success" as const, httpStatus: 200 as const, response: {} };
function fixture(result: typeof success | SignedReadFailure = temporary()) {
  vi.useFakeTimers();
  vi.spyOn(Math, "random").mockReturnValue(0);
  const runtime = createSignedRequestRuntime();
  const request = runtime.begin("job-list");
  let signature = 0;
  const prepare = vi.fn(async () => ({
    method: "GET", url: "https://api.example.test/v1/jobs",
    headers: { "Signature-Input": `attempt-${++signature}` }
  }) as unknown as Rfc9421SignedRequest<"GET", undefined>);
  const invoke = vi.fn(async (_signed: Rfc9421SignedRequest<"GET", undefined>, _signal: AbortSignal) => result);
  const accept = vi.fn((value: typeof success | SignedReadFailure) => value.status === "success"
    ? { outcome: { kind: "response" as const, status: 200 } }
    : developerSnapshotFromResult(value, []));
  const fail = vi.fn();
  let current = true;
  const run = () => runtime.executeRead({
    request, renderSecrets: [], prepare, invoke, accept, fail, ownsRequest: () => current
  });
  return { runtime, request, prepare, invoke, accept, fail, run, revoke: () => { current = false; } };
}

describe("transient signed read recovery", () => {
  it.each([429, 502, 503, 504])("freshly signs a delayed retry after HTTP %s and keeps both attempts", async (status) => {
    const f = fixture(temporary(status));
    f.invoke.mockResolvedValueOnce(temporary(status)).mockResolvedValueOnce(success);
    const completion = f.run();
    await vi.advanceTimersByTimeAsync(999);
    expect(f.invoke).toHaveBeenCalledTimes(1);
    expect(f.accept).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await completion;
    expect(f.prepare).toHaveBeenCalledTimes(2);
    expect(f.invoke.mock.calls[0]![0].headers).not.toEqual(f.invoke.mock.calls[1]![0].headers);
    expect(f.invoke.mock.calls[0]![1]).toBe(f.invoke.mock.calls[1]![1]);
    expect(f.accept).toHaveBeenCalledExactlyOnceWith(success, []);
    expect(f.runtime.readHistory().map(entry => entry.snapshot.outcome))
      .toMatchObject([{ kind: "response", status: 200 }, { kind: "response", status }]);
    expect(f.fail).not.toHaveBeenCalled();
  });

  it("stops after three HTTP attempts and reports only the terminal failure", async () => {
    const failure = temporary();
    const f = fixture(failure);
    const completion = f.run();
    await vi.runAllTimersAsync();
    await completion;
    expect(f.invoke).toHaveBeenCalledTimes(3);
    expect(f.accept).toHaveBeenCalledExactlyOnceWith(failure, []);
    expect(f.runtime.readHistory()).toHaveLength(3);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("honours a server delay and declines a delay beyond the retry window", async () => {
    const f = fixture(temporary(503, 5000));
    f.invoke.mockResolvedValueOnce(temporary(503, 5000)).mockResolvedValueOnce(success);
    const completion = f.run();
    await vi.advanceTimersByTimeAsync(4999);
    expect(f.invoke).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await completion;
    expect(f.invoke).toHaveBeenCalledTimes(2);
    const excessive = fixture(temporary(503, 60_000));
    await excessive.run();
    expect(excessive.invoke).toHaveBeenCalledTimes(1);
    expect(excessive.accept).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not schedule another attempt when the current response already used the retry window", async () => {
    const f = fixture();
    f.invoke.mockImplementationOnce(async () => {
      vi.setSystemTime(Date.now() + 16_000);
      return temporary();
    });
    await f.run();
    expect(f.invoke).toHaveBeenCalledOnce();
  });

  it.each(["waiting", "signing"])("does not send a retry after the deadline expires during %s", async (phase) => {
    const f = fixture();
    const prepare = f.prepare.getMockImplementation()!;
    if (phase === "signing") {
      f.prepare.mockImplementationOnce(prepare).mockImplementationOnce(async () => {
        vi.setSystemTime(Date.now() + 16_000);
        return prepare();
      });
    }
    const completion = f.run();
    await vi.advanceTimersByTimeAsync(0);
    if (phase === "waiting") vi.setSystemTime(Date.now() + 16_000);
    await vi.runAllTimersAsync();
    await completion;
    expect(f.invoke).toHaveBeenCalledOnce();
    expect(f.accept).toHaveBeenCalledExactlyOnceWith(temporary(), []);
    expect(f.runtime.readHistory()).toHaveLength(1);
  });

  it.each(["cancel", "supersede", "context"] as const)("stops a delayed retry after %s", async (change) => {
    const f = fixture();
    const completion = f.run();
    await vi.advanceTimersByTimeAsync(0);
    if (change === "cancel") f.runtime.cancel("job-list");
    if (change === "supersede") f.runtime.begin("job-list");
    if (change === "context") f.revoke();
    await vi.runAllTimersAsync();
    await completion;
    expect(f.prepare).toHaveBeenCalledOnce();
    expect(f.accept).not.toHaveBeenCalled();
    expect(f.fail).not.toHaveBeenCalled();
    expect(f.runtime.readHistory()[0]!.snapshot.outcome).toMatchObject({ kind: "response", status: 503 });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("stops before handoff if the context changes while preparing the retry", async () => {
    const f = fixture();
    f.prepare.mockImplementationOnce(async () => ({
      method: "GET", url: "https://api.example.test/v1/jobs", headers: {}
    }) as unknown as Rfc9421SignedRequest<"GET", undefined>);
    const ordinaryPrepare = f.prepare.getMockImplementation()!;
    f.prepare.mockImplementationOnce(async () => { f.revoke(); return ordinaryPrepare(); });
    const completion = f.run();
    await vi.runAllTimersAsync();
    await completion;
    expect(f.prepare).toHaveBeenCalledTimes(2);
    expect(f.invoke).toHaveBeenCalledOnce();
    expect(f.accept).not.toHaveBeenCalled();
  });

  it.each([401, 403, 404, 409, 500])("does not retry HTTP %s", async (status) => {
    const f = fixture(temporary(status));
    await f.run();
    expect(f.invoke).toHaveBeenCalledOnce();
    expect(f.accept).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("Retry-After", () => {
  it("resolves obsolete years against the current century rather than the platform pivot", () => {
    const now = Date.parse("01 Jan 2026 00:00:00 GMT");
    expect(retryAfterMilliseconds("Sunday, 06-Nov-70 08:49:37 GMT", now))
      .toBe(Date.parse("06 Nov 2070 08:49:37 GMT") - now);
    expect(retryAfterMilliseconds("Sunday, 06-Nov-94 08:49:37 GMT", now)).toBe(0);
  });
  const now = Date.parse("Sun, 06 Nov 1994 08:49:30 GMT");
  it.each([
    ["7", 7000], ["0", 0],
    ["Sun, 06 Nov 1994 08:49:37 GMT", 7000],
    ["Sunday, 06-Nov-94 08:49:37 GMT", 7000],
    ["Sun Nov  6 08:49:37 1994", 7000],
    ["Sun, 06 Nov 1994 08:49:20 GMT", 0],
    [null, undefined], ["", undefined], ["-1", undefined], ["1.5", undefined], ["tomorrow", undefined],
    ["9999999999999999999999999999999999", Number.MAX_SAFE_INTEGER]
  ])("parses %s without permitting an earlier retry", (value, expected) => {
    expect(retryAfterMilliseconds(value as string | null, now)).toBe(expected);
  });
});
