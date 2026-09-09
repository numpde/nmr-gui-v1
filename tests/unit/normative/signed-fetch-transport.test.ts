import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { publicApiResponse } from "../helpers/public-api-response";

import {
  executeSignedJsonFetch as executeSignedJsonFetchWithMethod,
  executeSignedNoContentFetch as executeSignedNoContentFetchWithMethod,
  SIGNED_FETCH_TIMEOUT_MS,
  type SignedFetchRequest,
  type SignedGetRequest
} from "../../../src/api/signed-fetch-transport";
import {
  getAuthenticationVerificationOperation,
  getJobCancellationOperation,
  getJobCreateOperation,
  getJobDescriptionUpdateOperation,
  getJobListOperation,
  getJobProviderSelectionUpdateOperation
} from "../../../src/api/contract";
import {
  signedTestGet,
  signedTestPatch,
  signedTestPost,
  signedTestPut,
  signedTestPutWithBody
} from "../helpers/signed-request";

const NO_CONTENT_SUCCESS = {
  kind: "no-content",
  httpStatus: 204,
  cacheControl: "no-store",
  maxResponseBytes: 1024 * 1024
} as const;
const TEST_MAX_RESPONSE_BYTES = 1024 * 1024;

function executeSignedJsonFetch(
  signedRequest: SignedGetRequest,
  fetchImpl: typeof fetch = globalThis.fetch,
  options: { maxResponseBytes?: number } = {}
) {
  return executeSignedJsonFetchWithMethod(
    signedRequest,
    {
      ...getJobListOperation(),
      maxResponseBytes: options.maxResponseBytes ?? TEST_MAX_RESPONSE_BYTES
    },
    fetchImpl
  );
}

function executeSignedNoContentFetch(
  signedRequest: SignedFetchRequest,
  success: typeof NO_CONTENT_SUCCESS,
  fetchImpl: typeof fetch = globalThis.fetch
) {
  return executeSignedNoContentFetchWithMethod(
    signedRequest,
    {
      ...getAuthenticationVerificationOperation(),
      method: signedRequest.signedRequest.method,
      success
    },
    fetchImpl
  );
}

let BASE_REQUEST: SignedGetRequest;

function request(
  overrides: Partial<Omit<SignedGetRequest, "signedRequest">> = {}
): SignedGetRequest {
  return {
    ...BASE_REQUEST,
    ...overrides
  };
}

describe("signed fetch transport", () => {
  beforeAll(async () => {
    BASE_REQUEST = await signedTestGet(
      "https://api.example.test/v1/jobs"
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("rejects runtime method and body-shape mismatches before fetch", async () => {
    const fetchImpl = vi.fn();
    await expect(executeSignedJsonFetchWithMethod(
      request(),
      {
        ...getJobListOperation(),
        method: "PUT",
        maxResponseBytes: TEST_MAX_RESPONSE_BYTES
      },
      fetchImpl
    )).rejects.toThrow("method must match");
    const put = await signedTestPut("https://api.example.test/v1/jobs");
    await expect(executeSignedJsonFetchWithMethod(
      put,
      {
        ...getJobListOperation(),
        method: "POST",
        maxResponseBytes: TEST_MAX_RESPONSE_BYTES
      },
      fetchImpl
    )).rejects.toThrow("method must match");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rejects a structural forgery before fetch", async () => {
    const fetchImpl = vi.fn();
    const forged = {
      ...request(),
      signedRequest: { ...request().signedRequest }
    } as unknown as SignedGetRequest;
    await expect(executeSignedJsonFetch(forged, fetchImpl)).rejects.toThrow(
      "must be produced by signRfc9421SigningMaterial"
    );
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rejects a bodyless request outside its trusted API origin before fetch", async () => {
    const fetchImpl = vi.fn();
    await expect(executeSignedNoContentFetch(
      await signedTestGet(
        "https://other.example.test/v1/authentication/verify"
      ),
      NO_CONTENT_SUCCESS,
      fetchImpl
    )).rejects.toThrow("expected API origin");
    await expect(executeSignedNoContentFetch(
      {
        ...await signedTestGet(
          "https://api.example.test/v1/authentication/verify"
        ),
        expectedApiOrigin: "http://api.example.test"
      },
      NO_CONTENT_SUCCESS,
      fetchImpl
    )).rejects.toThrow("expected API origin");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rejects a body-bearing request with mismatched or malformed authority", async () => {
    const fetchImpl = vi.fn();
    const postRequest: SignedFetchRequest = {
      ...await signedTestPost(
        "https://api.example.test/v1/jobs",
        "sensitive specification"
      ),
      expectedApiOrigin: "https://api.example.test/path",
    };
    await expect(executeSignedJsonFetchWithMethod(
      postRequest,
      getJobCreateOperation(),
      fetchImpl
    )).rejects.toThrow("expected API origin");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rejects a content type outside the signed JSON profile", async () => {
    const fetchImpl = vi.fn();
    const body = JSON.stringify({ description: "Exact body" });
    const signed = await signedTestPatch(
      "https://api.example.test/v1/jobs/job:one",
      body,
      { contentType: "text/plain" }
    );
    await expect(executeSignedJsonFetchWithMethod(
      signed,
      getJobDescriptionUpdateOperation(),
      fetchImpl
    )).rejects.toThrow(
      "must use application/json"
    );
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("adds transport-owned negotiation without changing signed headers", async () => {
    const signal = new AbortController().signal;
    const fetchImpl = vi.fn(
      async (_input: string | URL | Request, _init?: RequestInit) =>
        publicApiResponse("ok", {
          status: 200,
          headers: { "content-type": "application/json", "cache-control": "no-store" }
        })
    );

    await expect(executeSignedJsonFetch(request({ signal }), fetchImpl)).resolves.toMatchObject({
      kind: "response"
    });
    expect(fetchImpl).toHaveBeenCalledWith(request().signedRequest.url, {
      method: "GET",
      headers: {
        Accept: "application/json, application/problem+json",
        "Signature-Input": expect.any(String),
        Signature: expect.any(String)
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

  it("decodes a contract-conforming non-2xx problem", async () => {
    const fetchImpl = vi.fn(async () =>
      publicApiResponse(JSON.stringify({
        status: 422,
        title: "Invalid job",
        type: "urn:nmr-api:problem:invalid-job",
        instance: "urn:nmr-api:request:req-422",
        request_id: "req-422"
      }), {
        status: 422,
        headers: {
          "content-type": "application/problem+json; charset=utf-8",
          "cache-control": "no-store",
          "x-request-id": "req-422"
        }
      })
    );

    await expect(executeSignedJsonFetch(request(), fetchImpl)).resolves.toMatchObject({
      kind: "problem",
      httpStatus: 422,
      problem: { status: 422, title: "Invalid job" }
    });
  });

  it("preserves actionable detail only for an input Problem status", async () => {
    const response = publicApiResponse(JSON.stringify({
      status: 400,
      title: "Bad request",
      type: "urn:nmr-api:problem:bad-request",
      instance: "urn:nmr-api:request:req-400",
      request_id: "req-400",
      code: "job_list_request_invalid",
      detail: "project_ref must identify a visible Project."
    }), {
      status: 400,
      headers: {
        "content-type": "application/problem+json",
        "cache-control": "no-store",
        "x-request-id": "req-400"
      }
    });

    await expect(
      executeSignedJsonFetch(request(), vi.fn(async () => response))
    ).resolves.toMatchObject({
      kind: "problem",
      httpStatus: 400,
      problem: {
        status: 400,
        code: "job_list_request_invalid",
        detail: "project_ref must identify a visible Project."
      }
    });
  });

  it("keeps a definitive Problem while reporting cache-policy drift", async () => {
    const response = publicApiResponse(JSON.stringify({
      status: 403,
      title: "Authorization denied",
      type: "urn:nmr-api:problem:authorization-denied",
      instance: "urn:nmr-api:request:req-403",
      request_id: "req-403"
    }), {
      status: 403,
      headers: {
        "content-type": "application/problem+json",
        "x-request-id": "req-403"
      }
    });

    await expect(
      executeSignedJsonFetch(request(), vi.fn(async () => response))
    ).resolves.toEqual({
      kind: "problem",
      httpStatus: 403,
      problemSource: "problem-json",
      problem: {
        status: 403,
        title: "Authorization denied",
        type: "urn:nmr-api:problem:authorization-denied",
        requestId: "req-403"
      },
      contractIssues: ["cache-control"]
    });
  });

  it("keeps a declared Problem while reporting topology drift", async () => {
    const response = new Response(JSON.stringify({
      status: 403,
      title: "Authorization denied",
      type: "urn:nmr-api:problem:authorization-denied",
      instance: "urn:nmr-api:request:req-403",
      request_id: "req-403"
    }), {
      status: 403,
      headers: {
        "content-type": "application/problem+json",
        "cache-control": "no-store",
        "x-request-id": "req-403"
      }
    });

    await expect(
      executeSignedJsonFetch(request(), vi.fn(async () => response))
    ).resolves.toMatchObject({
      kind: "problem",
      httpStatus: 403,
      problemSource: "problem-json",
      contractIssues: ["nmr-api-topology"]
    });
  });

  it("preserves an informative external Problem while reporting API-contract drift", async () => {
    const response = new Response(JSON.stringify({
      type: "urn:nmr-edge:problem:upstream-unavailable",
      title: "Gateway could not reach the NMR API",
      status: 502,
      detail: "The API is unavailable or is not connected to the edge network."
    }), {
      status: 502,
      headers: {
        "content-type": "application/problem+json",
        "cache-control": "no-store",
        "x-request-id": "request:edge"
      }
    });

    await expect(
      executeSignedJsonFetch(request(), vi.fn(async () => response))
    ).resolves.toEqual({
      kind: "problem",
      httpStatus: 502,
      problemSource: "informative-problem-json",
      problem: {
        status: 502,
        title: "Gateway could not reach the NMR API",
        type: "urn:nmr-edge:problem:upstream-unavailable",
        detail: "The API is unavailable or is not connected to the edge network.",
        requestId: "request:edge"
      },
      contractIssues: ["body"]
    });
  });

  it.each([
    [undefined, "req-403"],
    ["request id", "req-403"],
    ["different-request", "req-403"],
    ["req-403", "different-request"]
  ])(
    "reports missing, invalid, or conflicting response correlation: header=%s body=%s",
    async (headerRequestId, bodyRequestId) => {
      const response = publicApiResponse(JSON.stringify({
        status: 403,
        title: "Authorization denied",
        type: "urn:nmr-api:problem:authorization-denied",
        instance: "urn:nmr-api:request:req-403",
        request_id: bodyRequestId
      }), {
        status: 403,
        headers: {
          "content-type": "application/problem+json",
          "cache-control": "no-store",
          ...(headerRequestId === undefined
            ? {}
            : { "x-request-id": headerRequestId })
        }
      });

      await expect(
        executeSignedJsonFetch(request(), vi.fn(async () => response))
      ).resolves.toMatchObject({
        problem: { requestId: bodyRequestId },
        contractIssues: ["request-id"]
      });
    }
  );

  it.each([
    { detail: "unexpected detail" },
    { code: "unexpected_code" },
    { extra: true }
  ])("reports an undeclared Problem field: %j", async (field) => {
    const response = publicApiResponse(JSON.stringify({
      status: 403,
      title: "Authorization denied",
      type: "urn:nmr-api:problem:authorization-denied",
      instance: "urn:nmr-api:request:req-403",
      request_id: "req-403",
      ...field
    }), {
      status: 403,
      headers: {
        "content-type": "application/problem+json",
        "cache-control": "no-store",
        "x-request-id": "req-403"
      }
    });

    await expect(
      executeSignedJsonFetch(request(), vi.fn(async () => response))
    ).resolves.toMatchObject({ contractIssues: ["body"] });
  });

  it("rejects ambiguous duplicate Problem members without losing correlation", async () => {
    const response = publicApiResponse(
      '{"status":403,"title":"Denied","type":"urn:nmr-api:problem:denied","instance":"urn:nmr-api:request:req-403","request_id":"other","request_id":"req-403"}',
      {
        status: 403,
        headers: {
          "content-type": "application/problem+json",
          "cache-control": "no-store",
          "x-request-id": "req-403"
        }
      }
    );

    const result = await executeSignedJsonFetch(
      request(),
      vi.fn(async () => response)
    );
    expect(result).toEqual({
      kind: "problem",
      httpStatus: 403,
      problemSource: "fallback",
      problem: { status: 403, title: "HTTP 403", requestId: "req-403" },
      contractIssues: ["body"]
    });
    if (result.kind !== "problem") throw new Error("Expected Problem evidence.");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.problem)).toBe(true);
    expect(Object.isFrozen(result.contractIssues)).toBe(true);
  });

  it("accepts a parameterized case-insensitive JSON success media type", async () => {
    const fetchImpl = vi.fn(async () =>
      publicApiResponse("{}", {
        status: 200,
        headers: {
          "content-type": "Application/JSON; Charset=UTF-8",
          "cache-control": "no-store"
        }
      })
    );

    await expect(executeSignedJsonFetch(request(), fetchImpl)).resolves.toEqual({
      kind: "response",
      httpStatus: 200,
      bodyText: "{}",
      responseHeaders: { location: null }
    });
  });

  it.each([undefined, "DEV"])(
    "rejects a JSON success with topology %s",
    async (topology) => {
      const response = new Response("{}", {
        status: 200,
        headers: {
          "content-type": "application/json",
          "cache-control": "no-store",
          ...(topology === undefined
            ? {}
            : { "nmr-api-topology": topology })
        }
      });

      await expect(
        executeSignedJsonFetch(request(), vi.fn(async () => response))
      ).resolves.toEqual({
        kind: "malformed-response",
        httpStatus: 200,
        reason: "nmr-api-topology"
      });
    }
  );

  it("sends a signed bodyless PUT without inventing request content", async () => {
    const fetchImpl = vi.fn(
      async (_input: string | URL | Request, _init?: RequestInit) =>
        publicApiResponse("{}", {
          status: 200,
          headers: { "content-type": "application/json", "cache-control": "no-store" }
        })
    );
    const putRequest = await signedTestPut(
      "https://api.example.test/v1/jobs/job:one/cancellation"
    );

    await executeSignedJsonFetchWithMethod(
      putRequest,
      getJobCancellationOperation(),
      fetchImpl
    );

    expect(fetchImpl).toHaveBeenCalledWith(
      putRequest.signedRequest.url,
      expect.objectContaining({ method: "PUT" })
    );
    expect(fetchImpl.mock.calls[0]?.[1]).not.toHaveProperty("body");
  });

  it("forwards one signed JSON PUT body without rewriting it", async () => {
    const body = '{"provider_refs":["provider:alpha"]}';
    const putRequest = await signedTestPutWithBody(
      "https://api.example.test/v1/jobs/job:one/providers",
      body
    );
    const fetchImpl = vi.fn(async () => publicApiResponse("{}", {
      status: 200,
      headers: { "content-type": "application/json", "cache-control": "no-store" }
    }));

    await executeSignedJsonFetchWithMethod(
      putRequest,
      getJobProviderSelectionUpdateOperation(),
      fetchImpl
    );

    expect(fetchImpl).toHaveBeenCalledWith(
      putRequest.signedRequest.url,
      expect.objectContaining({
        method: "PUT",
        body,
        headers: expect.objectContaining({
          "Content-Type": "application/json",
          "Content-Digest": expect.any(String)
        })
      })
    );
  });

  it("enforces each PUT operation's admitted body profile", async () => {
    const fetchImpl = vi.fn();
    const bodyfulCancellation = await signedTestPutWithBody(
      "https://api.example.test/v1/jobs/job:one/cancellation",
      "{}"
    );
    await expect(executeSignedJsonFetchWithMethod(
      bodyfulCancellation,
      getJobCancellationOperation(),
      fetchImpl
    )).rejects.toThrow("must be bodyless");

    const bodylessUpdate = await signedTestPut(
      "https://api.example.test/v1/jobs/job:one/providers"
    );
    await expect(executeSignedJsonFetchWithMethod(
      bodylessUpdate,
      getJobProviderSelectionUpdateOperation(),
      fetchImpl
    )).rejects.toThrow("must carry a JSON body");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rejects a bodyful PUT outside the signed JSON profile", async () => {
    const fetchImpl = vi.fn();
    const request = await signedTestPutWithBody(
      "https://api.example.test/v1/jobs/job:one/providers",
      '{"provider_refs":[]}',
      { contentType: "text/plain" }
    );
    await expect(executeSignedJsonFetchWithMethod(
      request,
      getJobProviderSelectionUpdateOperation(),
      fetchImpl
    )).rejects.toThrow("must use application/json");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rejects a JSON success without the contract cache policy", async () => {
    const response = publicApiResponse("{}", {
      status: 200,
      headers: { "content-type": "application/json" }
    });

    await expect(
      executeSignedJsonFetch(request(), vi.fn(async () => response))
    ).resolves.toEqual({
      kind: "malformed-response",
      httpStatus: 200,
      reason: "cache-control"
    });
  });

  it("accepts only the exact no-content success contract", async () => {
    const response = publicApiResponse(null, {
      status: 204,
      headers: { "cache-control": "no-store" }
    });

    await expect(
      executeSignedNoContentFetch(
        request(),
        NO_CONTENT_SUCCESS,
        vi.fn(async () => response)
      )
    ).resolves.toEqual({
      kind: "no-content-response",
      httpStatus: 204
    });
  });

  it.each([undefined, "DEV"])(
    "rejects a no-content success with topology %s",
    async (topology) => {
      const response = new Response(null, {
        status: 204,
        headers: {
          "cache-control": "no-store",
          ...(topology === undefined
            ? {}
            : { "nmr-api-topology": topology })
        }
      });

      await expect(executeSignedNoContentFetch(
        request(),
        NO_CONTENT_SUCCESS,
        vi.fn(async () => response)
      )).resolves.toEqual({
        kind: "malformed-response",
        httpStatus: 204,
        reason: "nmr-api-topology"
      });
    }
  );

  it.each([
    {
      name: "status",
      response: () =>
        publicApiResponse(null, {
          status: 200,
          headers: { "cache-control": "no-store" }
        }),
      reason: "status"
    },
    {
      name: "content type",
      response: () =>
        publicApiResponse(null, {
          status: 204,
          headers: {
            "cache-control": "no-store",
            "content-type": "application/json"
          }
        }),
      reason: "content-type"
    },
    {
      name: "cache policy",
      response: () => publicApiResponse(null, { status: 204 }),
      reason: "cache-control"
    }
  ])("rejects no-content success with the wrong $name", async ({ response, reason }) => {
    await expect(
      executeSignedNoContentFetch(
        request(),
        NO_CONTENT_SUCCESS,
        vi.fn(async () => response())
      )
    ).resolves.toEqual({
      kind: "malformed-response",
      httpStatus: reason === "status" ? 200 : 204,
      reason
    });
  });

  it.each(["json", "no-content"])("preserves Retry-After from an ordinary %s failure", async (lane) => {
    const response = publicApiResponse("Service unavailable", {
      status: 503, headers: { "content-type": "text/plain", "retry-after": "7" }
    });
    const fetch = vi.fn(async () => response);
    const result = lane === "json"
      ? await executeSignedJsonFetch(request(), fetch)
      : await executeSignedNoContentFetch(request(), NO_CONTENT_SUCCESS, fetch);
    expect(result).toMatchObject({ kind: "problem", httpStatus: 503, retryAfterMs: 7000 });
  });

  it("preserves non-success Problems in the no-content lane", async () => {
    const response = publicApiResponse(
      JSON.stringify({
        status: 401,
        title: "Request authentication failed",
        type: "urn:nmr-api:problem:authentication-failed",
        instance: "urn:nmr-api:request:test",
        request_id: "request:test"
      }),
      {
        status: 401,
        headers: {
          "content-type": "application/problem+json",
          "cache-control": "no-store",
          "x-request-id": "request:test"
        }
      }
    );

    await expect(
      executeSignedNoContentFetch(
        request(),
        NO_CONTENT_SUCCESS,
        vi.fn(async () => response)
      )
    ).resolves.toMatchObject({
      kind: "problem",
      httpStatus: 401,
      problemSource: "problem-json",
      problem: { status: 401, title: "Request authentication failed" }
    });
  });

  it("bounds non-success Problems by the no-content route budget", async () => {
    const cancel = vi.fn();
    const response = publicApiResponse(new ReadableStream({ cancel }), {
      status: 401,
      headers: {
        "content-type": "application/problem+json",
        "cache-control": "no-store",
        "content-length": "65",
        "x-request-id": "request:test"
      }
    });

    await expect(
      executeSignedNoContentFetch(
        request(),
        { ...NO_CONTENT_SUCCESS, maxResponseBytes: 64 },
        vi.fn(async () => response)
      )
    ).resolves.toEqual({
      kind: "problem",
      httpStatus: 401,
      problemSource: "fallback",
      problem: {
        status: 401,
        title: "HTTP 401",
        requestId: "request:test"
      },
      contractIssues: ["body"]
    });
    expect(cancel).toHaveBeenCalledOnce();
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects an invalid no-content response budget: %s",
    async (maxResponseBytes) => {
      const fetchImpl = vi.fn();
      await expect(
        executeSignedNoContentFetch(
          request(),
          { ...NO_CONTENT_SUCCESS, maxResponseBytes },
          fetchImpl
        )
      ).rejects.toThrow("positive safe integer");
      expect(fetchImpl).not.toHaveBeenCalled();
    }
  );

  it.each([null, "text/html"])(
    "rejects a successful response with non-JSON media type: %s",
    async (contentType) => {
      const cancel = vi.fn();
      const response = publicApiResponse(new ReadableStream({ cancel }), {
        status: 200,
        ...(contentType === null
          ? {}
          : { headers: { "content-type": contentType } })
      });

      await expect(
        executeSignedJsonFetch(request(), vi.fn(async () => response))
      ).resolves.toEqual({
        kind: "malformed-response",
        httpStatus: 200,
        reason: "content-type"
      });
      expect(cancel).toHaveBeenCalledOnce();
    }
  );

  it("rejects malformed UTF-8 across streamed chunks", async () => {
    const response = publicApiResponse(new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array([0x7b, 0x22, 0x78, 0x22, 0x3a, 0xc3]));
        controller.enqueue(new Uint8Array([0x28, 0x7d]));
        controller.close();
      }
    }), {
      status: 200,
      headers: { "content-type": "application/json", "cache-control": "no-store" }
    });

    await expect(
      executeSignedJsonFetch(request(), vi.fn(async () => response))
    ).resolves.toEqual({
      kind: "malformed-response",
      httpStatus: 200,
      reason: "invalid-utf8"
    });
  });

  it("uses a fallback problem for malformed UTF-8 in a non-success response", async () => {
    const response = publicApiResponse(new Uint8Array([0x7b, 0xff, 0x7d]), {
      status: 403,
      headers: {
        "content-type": "application/problem+json",
        "cache-control": "no-store",
        "x-request-id": "request:test"
      }
    });

    await expect(
      executeSignedJsonFetch(request(), vi.fn(async () => response))
    ).resolves.toEqual({
      kind: "problem",
      httpStatus: 403,
      problemSource: "fallback",
      problem: { status: 403, title: "HTTP 403", requestId: "request:test" },
      contractIssues: ["body"]
    });
  });

  it.each([" ", "request id", "request\tid", "request\u0001id", "request\u007fid", "requête"])(
    "does not promote an invalid response request ID into fallback evidence: %j",
    async (requestId) => {
      const response = publicApiResponse("not-json", {
        status: 403,
        headers: {
          "content-type": "application/problem+json",
          "cache-control": "no-store",
          "x-request-id": requestId
        }
      });

      await expect(
        executeSignedJsonFetch(request(), vi.fn(async () => response))
      ).resolves.toEqual({
        kind: "problem",
        httpStatus: 403,
        problemSource: "fallback",
        problem: { status: 403, title: "HTTP 403" },
        contractIssues: ["request-id", "body"]
      });
    }
  );

  it("uses a fallback problem when a non-success response body fails", async () => {
    const response = publicApiResponse(new ReadableStream({
      start(controller) {
        controller.error(new Error("body read failed"));
      }
    }), {
      status: 503,
      headers: {
        "content-type": "application/problem+json",
        "cache-control": "no-store",
        "x-request-id": "request:test",
        "retry-after": "7"
      }
    });

    await expect(
      executeSignedJsonFetch(request(), vi.fn(async () => response))
    ).resolves.toEqual({
      kind: "problem",
      httpStatus: 503,
      problemSource: "fallback",
      retryAfterMs: 7000,
      problem: { status: 503, title: "HTTP 503", requestId: "request:test" },
      contractIssues: ["body"]
    });
  });

  it.each([401, 503])(
    "keeps received non-success status %s authoritative across the body deadline",
    async (httpStatus) => {
      vi.useFakeTimers();
      const response = publicApiResponse(new ReadableStream(), {
        status: httpStatus,
        headers: {
          "content-type": "application/problem+json",
          "cache-control": "no-store",
          "x-request-id": "request:test",
        "retry-after": "7"
        }
      });
      const pending = executeSignedJsonFetch(request(), vi.fn(async () => response));

      await vi.advanceTimersByTimeAsync(SIGNED_FETCH_TIMEOUT_MS);

      await expect(pending).resolves.toEqual({
        kind: "problem",
        httpStatus,
        problemSource: "fallback",
        retryAfterMs: 7000,
        problem: {
          status: httpStatus,
          title: `HTTP ${httpStatus}`,
          requestId: "request:test"
        },
        contractIssues: ["body"]
      });
    }
  );

  it("keeps caller cancellation authoritative after non-success headers", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const abort = new DOMException("Cancelled by caller.", "AbortError");
    const response = publicApiResponse(new ReadableStream(), {
      status: 503,
      headers: { "content-type": "application/problem+json" }
    });
    const pending = executeSignedJsonFetch(
      request({ signal: controller.signal }),
      vi.fn(async () => response)
    );

    await vi.advanceTimersByTimeAsync(0);
    controller.abort(abort);

    await expect(pending).rejects.toBe(abort);
    await vi.advanceTimersByTimeAsync(SIGNED_FETCH_TIMEOUT_MS);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("normalizes browser fetch network rejection", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });

    await expect(executeSignedJsonFetch(request(), fetchImpl)).resolves.toEqual({
      kind: "network-error"
    });
  });

  it("does not launder fetch implementation defects as network failures", async () => {
    const defect = new Error("fetch implementation defect");
    const fetchImpl = vi.fn(async () => {
      throw defect;
    });

    await expect(executeSignedJsonFetch(request(), fetchImpl)).rejects.toBe(defect);
  });

  it("normalizes a success-body stream failure as network I/O", async () => {
    const response = publicApiResponse(new ReadableStream({
      start(controller) {
        controller.error(new Error("body stream failed"));
      }
    }), {
      status: 200,
      headers: {
        "content-type": "application/json",
        "cache-control": "no-store"
      }
    });

    await expect(
      executeSignedJsonFetch(request(), vi.fn(async () => response))
    ).resolves.toEqual({
      kind: "network-error"
    });
  });

  it("does not launder local response-policy defects as network failures", async () => {
    const defect = new Error("response policy defect");
    const response = {
      get ok(): boolean {
        throw defect;
      }
    } as Response;

    await expect(
      executeSignedJsonFetch(request(), vi.fn(async () => response))
    ).rejects.toBe(defect);
  });

  it("does not launder local request-construction defects as network failures", async () => {
    const defect = new Error("request construction defect");
    const malformedRequest = request();
    Object.defineProperty(malformedRequest, "signedRequest", {
      get() {
        throw defect;
      }
    });
    const fetchImpl = vi.fn();

    await expect(
      executeSignedJsonFetchWithMethod(
        malformedRequest,
        {
          ...getJobListOperation(),
          method: "GET",
          maxResponseBytes: TEST_MAX_RESPONSE_BYTES
        },
        fetchImpl
      )
    ).rejects.toBe(defect);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("preserves pre-aborted rejection", async () => {
    const controller = new AbortController();
    const abort = new DOMException("The operation was aborted.", "AbortError");
    controller.abort(abort);
    const fetchImpl = vi.fn();

    await expect(
      executeSignedJsonFetch(request({ signal: controller.signal }), fetchImpl)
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

    const pending = executeSignedJsonFetch(
      request({ signal: controller.signal }),
      fetchImpl
    );
    controller.abort(abort);

    await expect(pending).rejects.toBe(abort);
  });

  it("keeps the admitted cancellation signal after caller object mutation", async () => {
    const admitted = new AbortController();
    const replacement = new AbortController();
    const abort = new DOMException("Cancelled admitted request.", "AbortError");
    const mutableRequest = request({ signal: admitted.signal }) as {
      signal: AbortSignal;
    } & ReturnType<typeof request>;
    const pending = executeSignedJsonFetch(
      mutableRequest,
      vi.fn(() => new Promise<Response>(() => undefined))
    );

    mutableRequest.signal = replacement.signal;
    admitted.abort(abort);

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

    const pending = executeSignedJsonFetch(request(), fetchImpl);
    await vi.advanceTimersByTimeAsync(SIGNED_FETCH_TIMEOUT_MS);

    await expect(pending).resolves.toEqual({ kind: "timeout" });
  });

  it("settles the deadline even when the fetch replacement ignores abort", async () => {
    vi.useFakeTimers();
    const pending = executeSignedJsonFetch(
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
    const pending = executeSignedJsonFetch(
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
    const pending = executeSignedJsonFetch(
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
        publicApiResponse(
          new ReadableStream({
            start(controller) {
              init?.signal?.addEventListener(
                "abort",
                () => controller.error(init?.signal?.reason),
                { once: true }
              );
            }
          }),
          { status: 200, headers: { "content-type": "application/json", "cache-control": "no-store" } }
        )
    );

    const pending = executeSignedJsonFetch(request(), fetchImpl);
    await vi.advanceTimersByTimeAsync(SIGNED_FETCH_TIMEOUT_MS);

    await expect(pending).resolves.toEqual({ kind: "timeout" });
  });

  it("cleans up its timeout after the buffered response is complete", async () => {
    vi.useFakeTimers();

    await expect(
      executeSignedJsonFetch(
        request(),
        vi.fn(async () => publicApiResponse("ok", {
          status: 200,
          headers: { "content-type": "application/json", "cache-control": "no-store" }
        }))
      )
    ).resolves.toEqual({
      kind: "response",
      httpStatus: 200,
      bodyText: "ok",
      responseHeaders: { location: null }
    });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("rejects an oversized declared body and cancels its stream", async () => {
    const cancel = vi.fn(async () => {
      throw new Error("cancel failed");
    });
    const body = new ReadableStream({ cancel });
    const response = publicApiResponse(body, {
      status: 200,
      headers: {
        "content-type": "application/json",
        "cache-control": "no-store",
        "content-length": String(TEST_MAX_RESPONSE_BYTES + 1)
      }
    });

    await expect(
      executeSignedJsonFetch(request(), vi.fn(async () => response))
    ).resolves.toEqual({ kind: "response-too-large", httpStatus: 200 });
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("honors the route-specific response budget", async () => {
    const body = new Uint8Array(TEST_MAX_RESPONSE_BYTES + 1);
    body.fill(0x20);
    const routeLimit = body.byteLength;
    const response = publicApiResponse(
      new ReadableStream({
        start(controller) {
          controller.enqueue(body);
          controller.close();
        }
      }),
      {
        status: 200,
        headers: {
          "content-type": "application/json",
          "cache-control": "no-store"
        }
      }
    );

    const result = await executeSignedJsonFetch(
      request(),
      vi.fn(async () => response),
      { maxResponseBytes: routeLimit }
    );
    expect(result).toMatchObject({ kind: "response", httpStatus: 200 });
    if (result.kind !== "response") throw new Error("Expected a response.");
    expect(result.bodyText).toHaveLength(routeLimit);
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.responseHeaders)).toBe(true);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects an invalid route response budget: %s",
    async (maxResponseBytes) => {
      const fetchImpl = vi.fn();
      await expect(
        executeSignedJsonFetch(request(), fetchImpl, { maxResponseBytes })
      ).rejects.toThrow("positive safe integer");
      expect(fetchImpl).not.toHaveBeenCalled();
    }
  );

  it("rejects a chunked body when its bytes exceed the client limit", async () => {
    const oversized = new Uint8Array(
      TEST_MAX_RESPONSE_BYTES + 1
    );
    const cancel = vi.fn(async () => {
      throw new Error("cancel failed");
    });
    const response = publicApiResponse(
      new ReadableStream({
        start(controller) {
          controller.enqueue(oversized);
        },
        cancel
      }),
      {
        status: 200,
        headers: { "content-type": "application/json", "cache-control": "no-store" }
      }
    );

    await expect(
      executeSignedJsonFetch(request(), vi.fn(async () => response))
    ).resolves.toEqual({ kind: "response-too-large", httpStatus: 200 });
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("uses a fallback problem for an oversized non-success response", async () => {
    const response = publicApiResponse(new ReadableStream(), {
      status: 503,
      headers: {
        "content-type": "application/problem+json",
        "cache-control": "no-store",
        "x-request-id": "request:test",
        "content-length": String(TEST_MAX_RESPONSE_BYTES + 1)
      }
    });

    await expect(
      executeSignedJsonFetch(request(), vi.fn(async () => response))
    ).resolves.toEqual({
      kind: "problem",
      httpStatus: 503,
      problemSource: "fallback",
      problem: { status: 503, title: "HTTP 503", requestId: "request:test" },
      contractIssues: ["body"]
    });
  });
});
