import {
  analysisResultRef,
  executionAttemptRef
} from "../helpers/public-api-refs";
import { describe, expect, it, vi } from "vitest";

import { createApiClient } from "../../../src/api/client";
import { JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA_ID } from "../../../src/api/contract";
import {
  buildJobAnalysisResultReadUrl,
  runJobAnalysisResultRead,
  type ExpectedAnalysisResultRead,
  type SignedJobAnalysisResultReadRequest
} from "../../../src/api/job-analysis-result-read";
import { requireJobRef } from "../../../src/api/job-ref";
import { requireSha256Fingerprint } from "../../../src/api/sha256-fingerprint";
import { publicApiResponse } from "../helpers/public-api-response";
import { signedTestGet } from "../helpers/signed-request";
import { testResultSchemaId } from "../helpers/result-schema-id";
import { testCanonicalBase64 } from "../helpers/canonical-base64";

const apiClient = createApiClient({ nmrApiOrigin: "https://api.example.test" });
const RESULT_REF = analysisResultRef(`analysis_result:sha256:${"a".repeat(64)}`);
const ATTEMPT_REF = executionAttemptRef(
  `execution_attempt:sha256:${"c".repeat(64)}`
);
const HELLO_FINGERPRINT = requireSha256Fingerprint(
  "test fingerprint",
  "sha256:2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824"
);
const JOB_REF = requireJobRef("test Job reference", "job:one");
const DEFAULT_REQUEST_URL =
  `https://api.example.test/v1/jobs/job:one/analysis-results/${RESULT_REF}`;
const defaultRequest = await signedTestGet(DEFAULT_REQUEST_URL);
const expected: ExpectedAnalysisResultRead = {
  jobRef: JOB_REF,
  analysisResultRef: RESULT_REF,
  executionAttemptRef: ATTEMPT_REF,
  resultSchemaId: testResultSchemaId("nmr.result.v1"),
  resultFingerprint: HELLO_FINGERPRINT,
  resultByteLength: 5,
  createdAt: "2026-07-12T10:00:00Z"
};

function request(): SignedJobAnalysisResultReadRequest {
  return defaultRequest;
}

function body(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    schema_id: JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA_ID,
    job_ref: "job:one",
    analysis_result_ref: RESULT_REF,
    execution_attempt_ref: ATTEMPT_REF,
    result_schema_id: "nmr.result.v1",
    result_fingerprint: HELLO_FINGERPRINT,
    result_byte_length: 5,
    created_at: "2026-07-12T10:00:00Z",
    canonical_result_base64: "aGVsbG8=",
    ...overrides
  });
}

function problem(status: number, title: string): Response {
  return publicApiResponse(JSON.stringify({ status, title, type: "urn:nmr-api:problem:test", instance: "urn:nmr-api:request:test", request_id: "request:test" }), { status, headers: { "content-type": "application/problem+json", "cache-control": "no-store", "x-request-id": "request:test" } });
}

describe("Job AnalysisResult read API boundary", () => {
  it("pins selected result evidence before transport handoff", async () => {
    const selected = { ...expected };
    let release!: (response: Response) => void;
    const pending = runJobAnalysisResultRead(
      request(),
      selected,
      vi.fn(() => new Promise<Response>((resolve) => { release = resolve; }))
    );
    selected.resultSchemaId = testResultSchemaId("replacement");
    release(publicApiResponse(body(), {
      status: 200,
      headers: { "content-type": "application/json", "cache-control": "no-store" }
    }));

    await expect(pending).resolves.toMatchObject({ status: "success" });
  });

  it("builds a literal scoped URL and verifies canonical result bytes", async () => {
    expect(buildJobAnalysisResultReadUrl(apiClient, { jobRef: JOB_REF, analysisResultRef: RESULT_REF })).toBe(`https://api.example.test/v1/jobs/job:one/analysis-results/${RESULT_REF}`);
    const result = await runJobAnalysisResultRead(request(), expected, vi.fn(async () => publicApiResponse(body(), { status: 200, headers: { "content-type": "application/json", "cache-control": "no-store" } })));
    expect(result).toEqual({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA_ID,
        ...expected,
        canonicalResultBase64: testCanonicalBase64("aGVsbG8=")
      }
    });
    if (result.status !== "success") throw new Error("Expected result read.");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.response)).toBe(true);
    expect(Object.isFrozen(result.response.canonicalResultBase64)).toBe(true);
  });

  it.each([
    ["invalid JSON", "not-json"],
    ["extra key", body({ extra: true })],
    ["wrong Job", body({ job_ref: "job:other" })],
    ["wrong result ref", body({ analysis_result_ref: `analysis_result:sha256:${"b".repeat(64)}` })],
    ["wrong execution attempt ref", body({ execution_attempt_ref: `execution_attempt:sha256:${"d".repeat(64)}` })],
    ["wrong schema", body({ result_schema_id: "other" })],
    ["wrong metadata length", body({ result_byte_length: 4 })],
    ["noncanonical base64", body({ canonical_result_base64: "aGVsbG8" })],
    ["noncanonical base64 pad bits", body({ canonical_result_base64: "aGVsbG9=" })],
    ["base64 whitespace", body({ canonical_result_base64: "aGVs bG8=" })],
    ["base64 trailing newline", body({ canonical_result_base64: "aGVsbG8=\n" })],
    ["decoded length mismatch", body({ canonical_result_base64: "aGk=" })],
    ["fingerprint mismatch", body({ canonical_result_base64: "d29ybGQ=" })],
    ["wrong timestamp", body({ created_at: "2026-07-12T10:00:01Z" })]
  ])("rejects malformed success: %s", async (_name, responseBody) => {
    await expect(runJobAnalysisResultRead(request(), expected, vi.fn(async () => publicApiResponse(responseBody, { status: 200, headers: { "content-type": "application/json", "cache-control": "no-store" } })))).resolves.toMatchObject({ status: "malformed-success", httpStatus: 200 });
  });

  it("rejects result metadata above the accepted-result byte limit", async () => {
    const oversized = { ...expected, resultByteLength: 786_433 };
    await expect(runJobAnalysisResultRead(
      request(),
      oversized,
      vi.fn(async () => publicApiResponse(body({ result_byte_length: 786_433 }), {
        status: 200,
        headers: { "content-type": "application/json", "cache-control": "no-store" }
      }))
    )).resolves.toMatchObject({ status: "malformed-success", httpStatus: 200 });
  });

  it("rejects a non-200 success status before fingerprint processing", async () => {
    const digestSpy = vi.spyOn(globalThis.crypto.subtle, "digest");
    try {
      await expect(runJobAnalysisResultRead(
        request(),
        expected,
        vi.fn(async () => publicApiResponse(body(), {
          status: 206,
          headers: {
            "content-type": "application/json",
            "cache-control": "no-store"
          }
        }))
      )).resolves.toMatchObject({
        status: "malformed-success",
        httpStatus: 206
      });
      expect(digestSpy).not.toHaveBeenCalled();
    } finally {
      digestSpy.mockRestore();
    }
  });

  it("rejects signed path or selected-metadata mismatch before fetch", async () => {
    const fetchImpl = vi.fn();
    await expect((async () => runJobAnalysisResultRead(
      await signedTestGet(`${DEFAULT_REQUEST_URL}?extra=1`), expected, fetchImpl
    ))()).rejects.toThrow();
    await expect((async () => runJobAnalysisResultRead(
      await signedTestGet(`${DEFAULT_REQUEST_URL}#fragment`), expected, fetchImpl
    ))()).rejects.toThrow();
    await expect((async () => runJobAnalysisResultRead(
      await signedTestGet(DEFAULT_REQUEST_URL.replace("job:one", "job%3Aone")),
      expected,
      fetchImpl
    ))()).rejects.toThrow();
    await expect(runJobAnalysisResultRead(request(), { ...expected, jobRef: requireJobRef("test Job reference", "job:other") }, fetchImpl)).rejects.toThrow("Selected AnalysisResult metadata must match");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("reports local fingerprint verification failure without blaming the API", async () => {
    const digestSpy = vi
      .spyOn(globalThis.crypto.subtle, "digest")
      .mockRejectedValueOnce(new DOMException("digest unavailable", "OperationError"));
    try {
      await expect(runJobAnalysisResultRead(
        request(),
        expected,
        vi.fn(async () => publicApiResponse(body(), {
          status: 200,
          headers: {
            "content-type": "application/json",
            "cache-control": "no-store"
          }
        }))
      )).resolves.toEqual({
        status: "response-processing-failure",
        httpStatus: 200,
        message:
          "This client could not verify the selected result fingerprint. Retry the result read."
      });
    } finally {
      digestSpy.mockRestore();
    }
  });

  it("does not launder an unexpected fingerprint defect as a read outcome", async () => {
    const defect = new Error("fingerprint invariant failed");
    const digestSpy = vi.spyOn(globalThis.crypto.subtle, "digest").mockRejectedValueOnce(defect);
    try {
      await expect(runJobAnalysisResultRead(
        request(),
        expected,
        vi.fn(async () => publicApiResponse(body(), {
          status: 200,
          headers: { "content-type": "application/json", "cache-control": "no-store" }
        }))
      )).rejects.toBe(defect);
    } finally {
      digestSpy.mockRestore();
    }
  });

  it("preserves authentication, authorization, problem, network, and oversize outcomes", async () => {
    await expect(runJobAnalysisResultRead(request(), expected, vi.fn(async () => problem(401, "Authentication failed")))).resolves.toMatchObject({ status: "authentication-failure" });
    await expect(runJobAnalysisResultRead(request(), expected, vi.fn(async () => problem(403, "Authorization denied")))).resolves.toMatchObject({ status: "problem" });
    await expect(runJobAnalysisResultRead(request(), expected, vi.fn(async () => problem(503, "Unavailable")))).resolves.toMatchObject({ status: "problem" });
    await expect(runJobAnalysisResultRead(request(), expected, vi.fn(async () => { throw new TypeError("secret"); }))).resolves.toEqual({ status: "network-error", message: "Job-analysis-result-read request failed." });
    await expect(runJobAnalysisResultRead(request(), expected, vi.fn(async () => publicApiResponse("x", { status: 200, headers: { "content-type": "application/json", "cache-control": "no-store", "content-length": "2097153" } })))).resolves.toMatchObject({ status: "response-too-large", httpStatus: 200 });
  });

  it("maps the shared transport deadline", async () => {
    vi.useFakeTimers();
    try {
      const pending = runJobAnalysisResultRead(request(), expected, vi.fn((_input, init) => new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal?.reason)))));
      await vi.advanceTimersByTimeAsync(30_000);
      await expect(pending).resolves.toEqual({ status: "timeout", message: "Job-analysis-result-read request timed out." });
    } finally {
      vi.useRealTimers();
    }
  });
});
