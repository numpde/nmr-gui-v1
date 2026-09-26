import { describe, expect, it, vi } from "vitest";

import { createApiClient } from "../../../src/api/client";
import {
  JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID
} from "../../../src/api/job-analysis-result-list";
import {
  buildJobAnalysisResultListUrl,
  runJobAnalysisResultList,
  type SignedJobAnalysisResultListRequest
} from "../../../src/api/job-analysis-result-list";
import { requireJobRef } from "../../../src/api/job-ref";
import { testAnalysisResultListCursor } from "../helpers/list-cursor-token";
import { publicApiResponse } from "../helpers/public-api-response";
import { signedTestGet } from "../helpers/signed-request";

const apiClient = createApiClient({ nmrApiOrigin: "https://api.example.test" });
const RESULT_REF = `analysis_result:sha256:${"a".repeat(64)}`;
const ATTEMPT_REF = `execution_attempt:sha256:${"c".repeat(64)}`;
const FINGERPRINT = `sha256:${"b".repeat(64)}`;
const JOB_REF = requireJobRef("test Job reference", "job:one");
const DEFAULT_REQUEST_URL =
  "https://api.example.test/v1/jobs/job:one/analysis-results?limit=2";
const defaultRequest = await signedTestGet(DEFAULT_REQUEST_URL);

function request(): SignedJobAnalysisResultListRequest {
  return defaultRequest;
}

function item(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    analysis_result_ref: RESULT_REF,
    execution_attempt_ref: ATTEMPT_REF,
    provider_ref: "provider:one",
    result_schema_id: "nmr.result.v1",
    result_fingerprint: FINGERPRINT,
    result_byte_length: 5,
    created_at: "2026-07-12T10:00:00Z",
    ...overrides
  };
}

function body(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    schema_id: JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID,
    job_ref: "job:one",
    results: [item()],
    next_cursor: null,
    ...overrides
  });
}

function problem(status: number, title: string): Response {
  return publicApiResponse(
    JSON.stringify({
      status,
      title,
      type: "urn:nmr-api:problem:test",
      instance: "urn:nmr-api:request:test",
      request_id: "request:test"
    }),
    { status, headers: { "content-type": "application/problem+json", "cache-control": "no-store", "x-request-id": "request:test" } }
  );
}

describe("Job AnalysisResult list API boundary", () => {
  it("builds a literal scoped URL and executes the signed bodyless GET", async () => {
    expect(
      buildJobAnalysisResultListUrl(apiClient, {
        jobRef: JOB_REF,
        limit: 2,
        cursor: testAnalysisResultListCursor("next")
      })
    ).toBe(
      "https://api.example.test/v1/jobs/job:one/analysis-results?limit=2&cursor=next"
    );
    const signedRequest = request();
    const fetchImpl = vi.fn(async () =>
      publicApiResponse(body(), {
        status: 200,
        headers: { "content-type": "application/json", "cache-control": "no-store" }
      })
    );
    await expect(
      runJobAnalysisResultList(signedRequest, fetchImpl)
    ).resolves.toMatchObject({ status: "success", httpStatus: 200 });
    expect(fetchImpl).toHaveBeenCalledWith(signedRequest.signedRequest.url, {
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
  });

  it("decodes exact metadata correlated to the signed Job scope", async () => {
    const result = await runJobAnalysisResultList(
        request(),
        vi.fn(async () =>
          publicApiResponse(body(), {
            status: 200,
            headers: { "content-type": "application/json", "cache-control": "no-store" }
          })
        )
      );
    expect(result).toEqual({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID,
        jobRef: "job:one",
        results: [
          {
            analysisResultRef: RESULT_REF,
            executionAttemptRef: ATTEMPT_REF,
            providerRef: "provider:one",
            resultSchemaId: "nmr.result.v1",
            resultFingerprint: FINGERPRINT,
            resultByteLength: 5,
            createdAt: "2026-07-12T10:00:00Z"
          }
        ],
        nextCursor: null
      }
    });
    if (result.status !== "success") throw new Error("Expected AnalysisResult list.");
    expect(Object.isFrozen(result.response)).toBe(true);
    expect(Object.isFrozen(result.response.results)).toBe(true);
    expect(Object.isFrozen(result.response.results[0])).toBe(true);
  });

  it.each([
    ["invalid JSON", "not-json"],
    ["wrong Job", body({ job_ref: "job:other" })],
    ["extra envelope key", body({ extra: true })],
    ["invalid cursor", body({ next_cursor: "next page" })],
    ["invalid result ref", body({ results: [item({ analysis_result_ref: "bad" })] })],
    ["invalid execution attempt ref", body({ results: [item({ execution_attempt_ref: "bad" })] })],
    ["invalid provider", body({ results: [item({ provider_ref: "bad" })] })],
    ["wrong provider namespace", body({ results: [item({ provider_ref: "project:one" })] })],
    ["invalid fingerprint", body({ results: [item({ result_fingerprint: "bad" })] })],
    ["zero byte length", body({ results: [item({ result_byte_length: 0 })] })],
    ["oversized result", body({ results: [item({ result_byte_length: 786_433 })] })],
    ["invalid timestamp", body({ results: [item({ created_at: "today" })] })],
    ["extra item key", body({ results: [item({ extra: true })] })],
    ["over requested limit", body({ results: [item(), item({ analysis_result_ref: `analysis_result:sha256:${"c".repeat(64)}` })] })],
    ["duplicate result ref", body({ results: [item(), item()] })],
    ["over contract page cap", body({ results: Array.from({ length: 101 }, (_, index) => item({ analysis_result_ref: `analysis_result:sha256:${index.toString(16).padStart(64, "0")}` })) })]
  ])("rejects malformed success: %s", async (_name, responseBody) => {
    await expect(
      runJobAnalysisResultList(
        await signedTestGet("https://api.example.test/v1/jobs/job:one/analysis-results?limit=1"),
        vi.fn(async () =>
          publicApiResponse(responseBody, {
            status: 200,
            headers: { "content-type": "application/json", "cache-control": "no-store" }
          })
        )
      )
    ).resolves.toMatchObject({ status: "malformed-success", httpStatus: 200 });
  });

  it("accepts the published maximum result byte length", async () => {
    const fetchImpl = vi.fn(async () => publicApiResponse(
      body({ results: [item({ result_byte_length: 786_432 })] }),
      { status: 200, headers: { "content-type": "application/json", "cache-control": "no-store" } }
    ));
    await expect(runJobAnalysisResultList(request(), fetchImpl)).resolves.toMatchObject({
      status: "success",
      response: { results: [{ resultByteLength: 786_432 }] }
    });
  });

  it.each([
    "https://api.example.test/v1/jobs/job:one/analysis-results?limit=1&limit=2",
    "https://api.example.test/v1/jobs/job:one/analysis-results?cursor=a&cursor=b",
    "https://api.example.test/v1/jobs/job:one/analysis-results?cursor=bad%20cursor",
    "https://api.example.test/v1/jobs/job:one/analysis-results?unknown=x",
    "https://api.example.test/v1/jobs/not-a-ref/analysis-results",
    "https://api.example.test/v1/jobs/job%3Aone/analysis-results",
    "https://api.example.test/v1/jobs/job:one/analysis-results#fragment"
  ])("rejects invalid signed scope before fetch: %s", async (url) => {
    const fetchImpl = vi.fn();
    await expect((async () =>
      runJobAnalysisResultList(await signedTestGet(url), fetchImpl)
    )()).rejects.toThrow();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("preserves authentication, authorization, problem, network, and oversize outcomes", async () => {
    await expect(runJobAnalysisResultList(request(), vi.fn(async () => problem(401, "Authentication failed")))).resolves.toMatchObject({ status: "authentication-failure" });
    await expect(runJobAnalysisResultList(request(), vi.fn(async () => problem(403, "Authorization denied")))).resolves.toMatchObject({ status: "problem" });
    await expect(runJobAnalysisResultList(request(), vi.fn(async () => problem(503, "Unavailable")))).resolves.toMatchObject({ status: "problem" });
    await expect(runJobAnalysisResultList(request(), vi.fn(async () => { throw new TypeError("secret"); }))).resolves.toEqual({ status: "network-error", message: "Job-analysis-result-list request failed." });
    await expect(runJobAnalysisResultList(request(), vi.fn(async () => publicApiResponse("x", { status: 200, headers: { "content-type": "application/json", "cache-control": "no-store", "content-length": "2097153" } })))).resolves.toMatchObject({ status: "response-too-large", httpStatus: 200 });
  });

  it("maps the shared transport deadline", async () => {
    vi.useFakeTimers();
    try {
      const pending = runJobAnalysisResultList(
        request(),
        vi.fn((_input, init) => new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal?.reason))))
      );
      await vi.advanceTimersByTimeAsync(30_000);
      await expect(pending).resolves.toEqual({ status: "timeout", message: "Job-analysis-result-list request timed out." });
    } finally {
      vi.useRealTimers();
    }
  });
});
