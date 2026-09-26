import { projectRef } from "../helpers/public-api-refs";
import { describe, expect, it, vi } from "vitest";

import {
  ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID
} from "../../../src/api/analysis-kind-list";
import {
  buildAnalysisKindListUrl,
  runAnalysisKindList,
  type SignedAnalysisKindListRequest
} from "../../../src/api/analysis-kind-list";
import { createApiClient } from "../../../src/api/client";
import { testAnalysisKindListCursor } from "../helpers/list-cursor-token";
import { publicApiResponse } from "../helpers/public-api-response";
import { signedTestGet } from "../helpers/signed-request";

const apiClient = createApiClient({ nmrApiOrigin: "https://api.example.test" });
const DEFAULT_REQUEST_URL =
  "https://api.example.test/v1/analysis-kinds?project_ref=project%3Aalpha";
const defaultRequest = await signedTestGet(DEFAULT_REQUEST_URL);

function request(): SignedAnalysisKindListRequest {
  return defaultRequest;
}

function body(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    schema_id: ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID,
    project_ref: "project:alpha",
    analysis_kinds: [{ analysis_kind_ref: "nmr", name: "NMR" }],
    next_cursor: null,
    ...overrides
  });
}

describe("analysis-kind-list API boundary", () => {
  it("builds the scoped URL and decodes the correlated exact response", async () => {
    const url = buildAnalysisKindListUrl(apiClient, {
      projectRef: projectRef("project:alpha"),
      limit: 10,
      cursor: testAnalysisKindListCursor("next")
    });
    expect(url).toBe("https://api.example.test/v1/analysis-kinds?project_ref=project%3Aalpha&limit=10&cursor=next");
    const fetchImpl = vi.fn(async () =>
      publicApiResponse(body(), {
        status: 200,
        headers: { "content-type": "application/json", "cache-control": "no-store" }
      })
    );
    const result = await runAnalysisKindList(await signedTestGet(url), fetchImpl);
    expect(result).toEqual({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID,
        projectRef: "project:alpha",
        analysisKinds: [{ analysisKindRef: "nmr", name: "NMR" }],
        nextCursor: null
      }
    });
    if (result.status !== "success") throw new Error("Expected AnalysisKind list.");
    expect(Object.isFrozen(result.response)).toBe(true);
    expect(Object.isFrozen(result.response.analysisKinds)).toBe(true);
    expect(Object.isFrozen(result.response.analysisKinds[0])).toBe(true);
  });

  it("rejects a response larger than the signed page limit", async () => {
    const responseBody = body({
      analysis_kinds: [
        { analysis_kind_ref: "one", name: "One" },
        { analysis_kind_ref: "two", name: "Two" }
      ]
    });
    await expect(
      runAnalysisKindList(
        await signedTestGet("https://api.example.test/v1/analysis-kinds?project_ref=project%3Aalpha&limit=1"),
        vi.fn(async () =>
          publicApiResponse(responseBody, {
            status: 200,
            headers: { "content-type": "application/json", "cache-control": "no-store" }
          })
        )
      )
    ).resolves.toMatchObject({ status: "malformed-success" });
  });

  it.each([
    "https://api.example.test/v1/projects?project_ref=project%3Aalpha",
    "https://api.example.test/v1/analysis-kinds?project_ref=project%3Aalpha&unknown=1",
    "https://api.example.test/v1/analysis-kinds?project_ref=project%3Aalpha&limit=1&limit=2",
    "https://api.example.test/v1/analysis-kinds?project_ref=project%3Aalpha&cursor=not%20a%20token"
  ])("fails before fetch for an invalid signed URL: %s", async (url) => {
    const fetchImpl = vi.fn();
    await expect(runAnalysisKindList(await signedTestGet(url), fetchImpl)).rejects.toThrow();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each([
    ["invalid JSON", "not-json"],
    ["wrong schema", body({ schema_id: "wrong" })],
    ["wrong Project", body({ project_ref: "project:other" })],
    ["extra envelope key", body({ extra: true })],
    ["invalid cursor", body({ next_cursor: "next page" })],
    [
      "oversized page",
      body({
        analysis_kinds: Array.from({ length: 101 }, (_, index) => ({
          analysis_kind_ref: `kind_${index}`,
          name: `Kind ${index}`
        }))
      })
    ],
    ["empty name", body({ analysis_kinds: [{ analysis_kind_ref: "a", name: "" }] })],
    [
      "invalid AnalysisKindRef",
      body({ analysis_kinds: [{ analysis_kind_ref: "analysis:nmr", name: "NMR" }] })
    ],
    [
      "duplicate AnalysisKind identity",
      body({
        analysis_kinds: [
          { analysis_kind_ref: "nmr", name: "NMR" },
          { analysis_kind_ref: "nmr", name: "NMR" }
        ]
      })
    ],
    [
      "extra item key",
      body({
        analysis_kinds: [
          { analysis_kind_ref: "nmr", name: "NMR", enabled: true }
        ]
      })
    ]
  ])("rejects malformed success: %s", async (_name, responseBody) => {
    const fetchImpl = vi.fn(
      async () =>
        publicApiResponse(responseBody, {
          status: 200,
          headers: { "content-type": "application/json", "cache-control": "no-store" }
        })
    );
    await expect(
      runAnalysisKindList(request(), fetchImpl)
    ).resolves.toEqual({
      status: "malformed-success",
      httpStatus: 200,
      problem: {
        status: 200,
        title: "Malformed analysis-kind-list response"
      }
    });
  });

  it("preserves authentication, authorization, problem, and network outcomes", async () => {
    const response = (status: number, title: string) =>
      vi.fn(
        async () =>
          publicApiResponse(JSON.stringify({
            status,
            title,
            type: `urn:nmr-api:problem:test-${status}`,
            instance: `urn:nmr-api:request:test-${status}`,
            request_id: `test-${status}`
          }), {
            status,
            headers: { "content-type": "application/problem+json", "cache-control": "no-store", "x-request-id": `test-${status}` }
          })
      );
    await expect(
      runAnalysisKindList(
        request(),
        response(401, "Invalid signature")
      )
    ).resolves.toMatchObject({ status: "authentication-failure", httpStatus: 401 });
    await expect(
      runAnalysisKindList(
        request(),
        response(403, "Authorization denied")
      )
    ).resolves.toMatchObject({ status: "problem", httpStatus: 403 });
    await expect(
      runAnalysisKindList(
        request(),
        response(503, "Unavailable")
      )
    ).resolves.toMatchObject({ status: "problem", httpStatus: 503 });
    await expect(
      runAnalysisKindList(
        request(),
        vi.fn(async () => {
          throw new TypeError("secret-bearing failure");
        })
      )
    ).resolves.toEqual({
      status: "network-error",
      message: "Analysis-kind-list request failed."
    });
  });

  it("rethrows fetch cancellation instead of mapping it to network-error", async () => {
    const controller = new AbortController();
    controller.abort();
    const fetchImpl = vi.fn(async () => {
      throw new DOMException("The operation was aborted.", "AbortError");
    });

    await expect(
      runAnalysisKindList(
        { ...request(), signal: controller.signal },
        fetchImpl
      )
    ).rejects.toMatchObject({ name: "AbortError" });
  });

  it("maps the transport deadline to a safe AnalysisKind-list timeout", async () => {
    vi.useFakeTimers();
    try {
      const pending = runAnalysisKindList(
        request(),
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
        message: "Analysis-kind-list request timed out."
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("fails before fetch when the signed request does not own one Project scope", async () => {
    const fetchImpl = vi.fn();
    await expect(
      runAnalysisKindList(
        await signedTestGet(
          "https://api.example.test/v1/analysis-kinds"
        ),
        fetchImpl
      )
    ).rejects.toThrow(
      "Signed AnalysisKind-list request must contain one valid project_ref."
    );
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
