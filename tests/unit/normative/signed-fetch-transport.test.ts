import { afterEach, describe, expect, it, vi } from "vitest";

import {
  executeSignedFetch,
  SIGNED_FETCH_MAX_RESPONSE_BYTES,
  SIGNED_FETCH_TIMEOUT_MS,
  type SignedFetchRequest
} from "../../../src/api/signed-fetch-transport";

type SignedGetRequest = Extract<SignedFetchRequest, { method: "GET" }>;

function request(overrides: Partial<SignedGetRequest> = {}): SignedGetRequest {
  return {
    method: "GET",
    url: "https://api.example.test/v1/jobs",
    headers: {
      Accept: "application/vnd.signed-request+json",
      "Signature-Input": "sig-abc=(...)",
      Signature: "sig-abc=:signature:"
    },
    signal: new AbortController().signal,
    ...overrides
  };
}

describe("signed fetch transport", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("preserves signed headers over shared defaults and passes exact options", async () => {
    const signal = new AbortController().signal;
    const fetchImpl = vi.fn(
      async (_input: string | URL | Request, _init?: RequestInit) =>
        new Response("ok", { status: 200 })
    );

    await expect(executeSignedFetch(request({ signal }), fetchImpl)).resolves.toMatchObject({
      kind: "response"
    });
    expect(fetchImpl).toHaveBeenCalledWith(request({ signal }).url, {
      method: "GET",
      headers: {
        Accept: "application/vnd.signed-request+json",
        "Signature-Input": "sig-abc=(...)",
        Signature: "sig-abc=:signature:"
      },
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      signal: expect.any(AbortSignal)
    });
    const transportSignal = fetchImpl.mock.calls[0]?.[1]?.signal;
    expect(transportSignal).not.toBe(signal);
    expect(transportSignal?.aborted).toBe(false);
  });

  it("decodes non-2xx problem JSON and reports its source", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({
        status: 422,
        title: "Invalid job",
        type: "urn:nmr-api:problem:invalid-job",
        instance: "urn:nmr-api:request:req-422",
        request_id: "req-422"
      }), {
        status: 422,
        headers: { "content-type": "application/problem+json; charset=utf-8" }
      })
    );

    await expect(executeSignedFetch(request(), fetchImpl)).resolves.toMatchObject({
      kind: "problem",
      httpStatus: 422,
      problem: { status: 422, title: "Invalid job" },
      problemSource: "problem-json"
    });
  });

  it("normalizes ordinary fetch rejection", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("socket closed");
    });

    await expect(executeSignedFetch(request(), fetchImpl)).resolves.toEqual({
      kind: "network-error",
      message: "socket closed"
    });
  });

  it("preserves pre-aborted rejection", async () => {
    const controller = new AbortController();
    const abort = new DOMException("The operation was aborted.", "AbortError");
    controller.abort(abort);
    const fetchImpl = vi.fn();

    await expect(
      executeSignedFetch(request({ signal: controller.signal }), fetchImpl)
    ).rejects.toBe(abort);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("propagates caller cancellation through the transport signal", async () => {
    const controller = new AbortController();
    const abort = new DOMException("The operation was aborted.", "AbortError");
    const fetchImpl = vi.fn(
      (_input: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener(
            "abort",
            () => reject(init?.signal?.reason),
            { once: true }
          );
        })
    );

    const pending = executeSignedFetch(
      request({ signal: controller.signal }),
      fetchImpl
    );
    controller.abort(abort);

    await expect(pending).rejects.toBe(abort);
  });

  it("times out while fetch is pending", async () => {
    vi.useFakeTimers();
    const fetchImpl = vi.fn(
      (_input: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener(
            "abort",
            () => reject(init?.signal?.reason),
            { once: true }
          );
        })
    );

    const pending = executeSignedFetch(request(), fetchImpl);
    await vi.advanceTimersByTimeAsync(SIGNED_FETCH_TIMEOUT_MS);

    await expect(pending).resolves.toEqual({ kind: "timeout" });
  });

  it("settles the deadline even when the fetch replacement ignores abort", async () => {
    vi.useFakeTimers();
    const pending = executeSignedFetch(
      request(),
      vi.fn(() => new Promise<Response>(() => undefined))
    );

    await vi.advanceTimersByTimeAsync(SIGNED_FETCH_TIMEOUT_MS);

    await expect(pending).resolves.toEqual({ kind: "timeout" });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps the first abort cause when caller cancellation wins", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const abort = new DOMException("Cancelled by caller.", "AbortError");
    const pending = executeSignedFetch(
      request({ signal: controller.signal }),
      vi.fn(() => new Promise<Response>(() => undefined))
    );
    const rejection = expect(pending).rejects.toBe(abort);

    controller.abort(abort);
    await vi.advanceTimersByTimeAsync(SIGNED_FETCH_TIMEOUT_MS);

    await rejection;
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps the first abort cause when the deadline wins", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const pending = executeSignedFetch(
      request({ signal: controller.signal }),
      vi.fn(() => new Promise<Response>(() => undefined))
    );

    await vi.advanceTimersByTimeAsync(SIGNED_FETCH_TIMEOUT_MS);
    controller.abort(new DOMException("Late caller abort.", "AbortError"));

    await expect(pending).resolves.toEqual({ kind: "timeout" });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps the timeout active while consuming the response body", async () => {
    vi.useFakeTimers();
    const fetchImpl = vi.fn(
      async (_input: string | URL | Request, init?: RequestInit) =>
        new Response(
          new ReadableStream({
            start(controller) {
              init?.signal?.addEventListener(
                "abort",
                () => controller.error(init?.signal?.reason),
                { once: true }
              );
            }
          }),
          { status: 200 }
        )
    );

    const pending = executeSignedFetch(request(), fetchImpl);
    await vi.advanceTimersByTimeAsync(SIGNED_FETCH_TIMEOUT_MS);

    await expect(pending).resolves.toEqual({ kind: "timeout" });
  });

  it("cleans up its timeout after the buffered response is complete", async () => {
    vi.useFakeTimers();

    await expect(
      executeSignedFetch(
        request(),
        vi.fn(async () => new Response("ok", { status: 200 }))
      )
    ).resolves.toEqual({ kind: "response", httpStatus: 200, bodyText: "ok" });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("rejects an oversized declared body and cancels its stream", async () => {
    const cancel = vi.fn();
    const body = new ReadableStream({ cancel });
    const response = new Response(body, {
      status: 200,
      headers: {
        "content-length": String(SIGNED_FETCH_MAX_RESPONSE_BYTES + 1)
      }
    });

    await expect(
      executeSignedFetch(request(), vi.fn(async () => response))
    ).resolves.toEqual({ kind: "response-too-large", httpStatus: 200 });
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("rejects a chunked body when its bytes exceed the client limit", async () => {
    const oversized = new Uint8Array(SIGNED_FETCH_MAX_RESPONSE_BYTES + 1);
    const cancel = vi.fn();
    const response = new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(oversized);
        },
        cancel
      }),
      { status: 503 }
    );

    await expect(
      executeSignedFetch(request(), vi.fn(async () => response))
    ).resolves.toEqual({ kind: "response-too-large", httpStatus: 503 });
    expect(cancel).toHaveBeenCalledOnce();
  });
});
