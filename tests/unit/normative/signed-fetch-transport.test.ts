import { describe, expect, it, vi } from "vitest";

import {
  executeSignedFetch,
  type SignedFetchRequest
} from "../../../src/api/signed-fetch-transport";

function request(overrides: Partial<SignedFetchRequest> = {}): SignedFetchRequest {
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
  it("preserves signed headers over shared defaults and passes exact options", async () => {
    const signal = new AbortController().signal;
    const fetchImpl = vi.fn(async () => new Response("ok", { status: 200 }));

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
      signal
    });
  });

  it("decodes non-2xx problem JSON and reports its source", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ status: 422, title: "Invalid job" }), {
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
    controller.abort();
    const abort = new DOMException("The operation was aborted.", "AbortError");
    const fetchImpl = vi.fn(async () => {
      throw abort;
    });

    await expect(
      executeSignedFetch(request({ signal: controller.signal }), fetchImpl)
    ).rejects.toBe(abort);
  });
});
