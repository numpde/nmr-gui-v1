import { describe, expect, it, vi } from "vitest";

import {
  AUTH_PROBE_JOB_REF,
  buildAuthProbeUrl,
  runAuthProbe,
  type SignedAuthProbeRequest
} from "../../../src/api/auth-probe";
import { createApiClient } from "../../../src/api/client";
import { buildJobReadPath, getAuthProbeOperation } from "../../../src/api/contract";

const SIGNED_GET: SignedAuthProbeRequest = {
  method: "GET",
  url: "https://api.example.test/v1/jobs/job:diagnostic-probe",
  headers: {
    "Signature-Input": "sig-abc=(...)",
    Signature: "sig-abc=:signature:"
  },
  signal: new AbortController().signal
};

function invalidUtf8Json(jsonText: string): Uint8Array {
  const bytes = new TextEncoder().encode(jsonText);
  const marker = bytes.indexOf("~".charCodeAt(0));
  if (marker < 0) throw new Error("Invalid UTF-8 test body requires a marker.");
  bytes[marker] = 0xff;
  return bytes;
}

function validProbeSuccess(
  jobOverrides: Record<string, unknown> = {},
  responseOverrides: Record<string, unknown> = {}
): string {
  return JSON.stringify({
    schema_id: "nmr.job.read.response.v1",
    job: {
      actor_ref: "actor:one",
      analysis_kind_ref: "analysis:nmr",
      created_at: "2026-07-09T12:00:00Z",
      job_ref: AUTH_PROBE_JOB_REF,
      operation_ref: "operation:one",
      project_ref: "project:alpha",
      request_fingerprint: `sha256:${"a".repeat(64)}`,
      specification_fingerprint: `sha256:${"b".repeat(64)}`,
      state: "submitted",
      ...jobOverrides
    },
    ...responseOverrides
  });
}

describe("auth probe API helper", () => {
  it("selects the contract-owned signed bodyless Job-read operation", () => {
    expect(getAuthProbeOperation()).toEqual({
      method: "GET",
      pathTemplate: "/v1/jobs/{job_ref}"
    });
    expect(buildJobReadPath(AUTH_PROBE_JOB_REF)).toBe(
      "/v1/jobs/job:diagnostic-probe"
    );
  });

  it("uses the bodyless Job-read route as the cheap signed probe endpoint", () => {
    const apiClient = createApiClient({
      nmrApiOrigin: "https://api.example.test"
    });

    expect(buildAuthProbeUrl(apiClient)).toBe(
      "https://api.example.test/v1/jobs/job:diagnostic-probe"
    );
  });

  it("fails before a route path can switch API authority or fragment", () => {
    const apiClient = createApiClient({
      nmrApiOrigin: "https://api.example.test"
    });

    expect(() => apiClient.url("//evil.example.test/v1/jobs/job:abc")).toThrow(
      "API path must be an origin-relative path."
    );
    expect(() => apiClient.url("/v1/jobs/job:abc#debug")).toThrow(
      "API path must not contain URL authority or fragment syntax."
    );
  });

  it.each(["job/abc", "job?abc", "job#abc", "job%3Aabc", "job\\abc", "job abc"])(
    "rejects unsafe job refs before building a path: %s",
    (jobRef) => {
      expect(() => buildJobReadPath(jobRef)).toThrow(
        "Job reference is not safe for a route path segment."
      );
    }
  );

  it("sends a no-store signed GET request", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(validProbeSuccess(), {
        status: 200,
        headers: { "content-type": "application/json" }
      })
    );

    await expect(runAuthProbe(SIGNED_GET, fetchImpl)).resolves.toEqual({
      status: "success",
      httpStatus: 200
    });
    expect(fetchImpl).toHaveBeenCalledWith(SIGNED_GET.url, {
      method: "GET",
      headers: {
        Accept: "application/json, application/problem+json",
        "Signature-Input": "sig-abc=(...)",
        Signature: "sig-abc=:signature:"
      },
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      signal: expect.any(AbortSignal)
    });
  });

  it.each([
    ["invalid JSON", "not-json"],
    ["wrong schema", validProbeSuccess({}, { schema_id: "wrong" })],
    ["open envelope", validProbeSuccess({}, { unexpected: true })],
    ["wrong Job", validProbeSuccess({ job_ref: "job:other" })],
    ["open Job", validProbeSuccess({ unexpected: true })]
  ])("does not use a malformed Job-read success as auth proof: %s", async (_name, body) => {
    const response = new Response(body, {
      status: 200,
      headers: { "content-type": "application/json" }
    });

    await expect(
      runAuthProbe(SIGNED_GET, vi.fn(async () => response))
    ).resolves.toEqual({
      status: "malformed-success",
      httpStatus: 200,
      problem: {
        status: 200,
        title: "Malformed authentication-probe response"
      }
    });
  });

  it("does not report a wrong-media success as an authenticated probe", async () => {
    const response = new Response("{}", {
      status: 200,
      headers: { "content-type": "text/html" }
    });

    await expect(
      runAuthProbe(SIGNED_GET, vi.fn(async () => response))
    ).resolves.toEqual({
      status: "malformed-success",
      httpStatus: 200,
      problem: {
        status: 200,
        title: "Malformed authentication-probe response"
      }
    });
  });

  it.each([
    "https://api.example.test/v1/jobs/job:other",
    "https://api.example.test/v1/jobs/job:diagnostic-probe?unexpected=1",
    "https://api.example.test/v1/jobs/job:diagnostic-probe#unexpected"
  ])("rejects a signed request outside the diagnostic route: %s", async (url) => {
    const fetchImpl = vi.fn();
    await expect(runAuthProbe({ ...SIGNED_GET, url }, fetchImpl)).rejects.toThrow();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each(["pre-aborted", "aborted during fetch"])(
    "rethrows %s fetch cancellation instead of mapping it to network-error",
    async (mode) => {
      const controller = new AbortController();
      if (mode === "pre-aborted") {
        controller.abort();
      }
      const fetchImpl = vi.fn(
        async (
          _url: RequestInfo | URL,
          options: RequestInit = {}
        ): Promise<Response> =>
          new Promise((_resolve, reject) => {
            const abort = () =>
              reject(new DOMException("The operation was aborted.", "AbortError"));
            if (options.signal?.aborted) {
              abort();
              return;
            }
            options.signal?.addEventListener("abort", abort, { once: true });
            controller.abort();
          })
      );

      await expect(
        runAuthProbe(
          { ...SIGNED_GET, signal: controller.signal },
          fetchImpl
        )
      ).rejects.toMatchObject({ name: "AbortError" });
    }
  );

  it("classifies auth failures and absent diagnostic jobs", async () => {
    const authFailure = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            status: 401,
            title: "Invalid signature",
            type: "urn:nmr-api:problem:invalid-signature",
            instance: "urn:nmr-api:request:req-401",
            request_id: "req-401"
          }),
          {
            status: 401,
            headers: { "content-type": "application/problem+json" }
          }
        )
    );
    const absentJob = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            status: 404,
            title: "No matching resource",
            type: "urn:nmr-api:problem:not-found",
            instance: "urn:nmr-api:request:req-404",
            request_id: "req-404"
          }),
          {
            status: 404,
            headers: { "content-type": "application/problem+json; charset=utf-8" }
          }
        )
    );

    await expect(runAuthProbe(SIGNED_GET, authFailure)).resolves.toEqual({
      status: "auth-failure",
      httpStatus: 401,
      problem: {
        status: 401,
        title: "Invalid signature",
        type: "urn:nmr-api:problem:invalid-signature",
        requestId: "req-401"
      }
    });
    await expect(runAuthProbe(SIGNED_GET, absentJob)).resolves.toEqual({
      status: "reached-absent-job",
      httpStatus: 404,
      problem: {
        status: 404,
        title: "No matching resource",
        type: "urn:nmr-api:problem:not-found",
        requestId: "req-404"
      }
    });
  });

  it("classifies stable authorization denial as proof that the signed route was reached", async () => {
    const authorizationDenied = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            status: 403,
            title: "Authorization denied",
            type: "urn:nmr-api:problem:authorization-denied",
            instance: "urn:nmr-api:request:req-403",
            request_id: "req-403"
          }),
          {
            status: 403,
            headers: { "content-type": "application/problem+json" }
          }
        )
    );

    await expect(runAuthProbe(SIGNED_GET, authorizationDenied)).resolves.toEqual({
      status: "reached-protected-route",
      httpStatus: 403,
      problem: {
        status: 403,
        title: "Authorization denied",
        type: "urn:nmr-api:problem:authorization-denied",
        requestId: "req-403"
      }
    });
  });

  it("does not treat an unstable 404 as proof that the signed API route was reached", async () => {
    const html404 = vi.fn(
      async () =>
        new Response("<h1>not found</h1>", {
          status: 404,
          headers: { "content-type": "text/html" }
        })
    );
    const mismatchedProblem404 = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            status: 502,
            title: "Proxy problem"
          }),
          {
            status: 404,
            headers: { "content-type": "application/problem+json" }
          }
        )
    );
    const genericProblem404 = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            status: 404,
            title: "Page not found"
          }),
          {
            status: 404,
            headers: { "content-type": "application/problem+json" }
          }
        )
    );

    await expect(runAuthProbe(SIGNED_GET, html404)).resolves.toEqual({
      status: "problem",
      httpStatus: 404,
      problem: { status: 404, title: "HTTP 404" }
    });
    await expect(runAuthProbe(SIGNED_GET, mismatchedProblem404)).resolves.toEqual({
      status: "problem",
      httpStatus: 404,
      problem: { status: 404, title: "HTTP 404" }
    });
    await expect(runAuthProbe(SIGNED_GET, genericProblem404)).resolves.toEqual({
      status: "problem",
      httpStatus: 404,
      problem: { status: 404, title: "HTTP 404" }
    });
  });

  it("does not use a corrupt problem body as protected-route proof", async () => {
    const response = new Response(
      invalidUtf8Json(JSON.stringify({
        status: 404,
        title: "No matching ~ resource",
        type: "urn:nmr-api:problem:not-found",
        instance: "urn:nmr-api:request:req-404",
        request_id: "req-404"
      })),
      {
        status: 404,
        headers: { "content-type": "application/problem+json" }
      }
    );

    await expect(
      runAuthProbe(SIGNED_GET, vi.fn(async () => response))
    ).resolves.toEqual({
      status: "problem",
      httpStatus: 404,
      problem: { status: 404, title: "HTTP 404" }
    });
  });

  it("does not infer a private auth cause from problem prose", async () => {
    const clockLikeAuthFailure = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            status: 401,
            title: "Signature expired",
            detail: "created timestamp is outside the accepted clock window",
            type: "urn:nmr-api:problem:signature-expired",
            instance: "urn:nmr-api:request:req-clock",
            request_id: "req-clock"
          }),
          {
            status: 401,
            headers: { "content-type": "application/problem+json" }
          }
        )
    );
    const networkFailure = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });

    await expect(runAuthProbe(SIGNED_GET, clockLikeAuthFailure)).resolves.toEqual({
      status: "auth-failure",
      httpStatus: 401,
      problem: {
        status: 401,
        title: "Signature expired",
        detail: "created timestamp is outside the accepted clock window",
        type: "urn:nmr-api:problem:signature-expired",
        requestId: "req-clock"
      }
    });
    await expect(runAuthProbe(SIGNED_GET, networkFailure)).resolves.toEqual({
      status: "network-error",
      message: "Authentication probe request failed."
    });
  });

  it("maps the transport deadline to a safe probe timeout", async () => {
    vi.useFakeTimers();
    try {
      const pending = runAuthProbe(
        SIGNED_GET,
        vi.fn(
          (_input: string | URL | Request, init?: RequestInit) =>
            new Promise<Response>((_resolve, reject) => {
              init?.signal?.addEventListener("abort", () =>
                reject(init?.signal?.reason)
              );
            })
        )
      );
      await vi.advanceTimersByTimeAsync(30_000);
      await expect(pending).resolves.toEqual({
        status: "timeout",
        message: "Authentication probe timed out."
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not classify non-auth time wording as clock skew", async () => {
    const serverProblem = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            status: 500,
            title: "Upstream timeout",
            type: "urn:nmr-api:problem:upstream-timeout",
            instance: "urn:nmr-api:request:req-500",
            request_id: "req-500"
          }),
          {
            status: 500,
            headers: { "content-type": "application/problem+json" }
          }
        )
    );

    await expect(runAuthProbe(SIGNED_GET, serverProblem)).resolves.toEqual({
      status: "problem",
      httpStatus: 500,
      problem: {
        status: 500,
        title: "Upstream timeout",
        type: "urn:nmr-api:problem:upstream-timeout",
        requestId: "req-500"
      }
    });
  });
});
