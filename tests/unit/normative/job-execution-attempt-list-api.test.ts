import { describe, expect, it, vi } from "vitest";

import { createApiClient } from "../../../src/api/client";
import { JOB_EXECUTION_ATTEMPT_LIST_RESPONSE_SCHEMA_ID } from "../../../src/api/contract";
import {
  buildJobExecutionAttemptListUrl,
  runJobExecutionAttemptList,
  type SignedJobExecutionAttemptListRequest
} from "../../../src/api/job-execution-attempt-list";
import { requireJobRef } from "../../../src/api/job-ref";
import { testExecutionAttemptListCursor } from "../helpers/list-cursor-token";
import { publicApiResponse } from "../helpers/public-api-response";
import { signedTestGet } from "../helpers/signed-request";

const apiClient = createApiClient({ nmrApiOrigin: "https://api.example.test" });
const ATTEMPT_REF = `execution_attempt:sha256:${"a".repeat(64)}`;
const JOB_REF = requireJobRef("test Job reference", "job:one");
const DEFAULT_URL =
  "https://api.example.test/v1/jobs/job:one/execution-attempts?limit=3";
const defaultRequest = await signedTestGet(DEFAULT_URL);

function request(): SignedJobExecutionAttemptListRequest {
  return defaultRequest;
}

function attempt(overrides: Record<string, unknown> = {}) {
  return {
    execution_attempt_ref: ATTEMPT_REF,
    provider_ref: "provider:one",
    state: "succeeded",
    started_at: "2026-07-30T10:00:00Z",
    updated_at: "2026-07-30T10:05:00Z",
    provider_condition: null,
    ...overrides
  };
}

function without(
  value: Record<string, unknown>,
  name: string
): Record<string, unknown> {
  const copy = { ...value };
  delete copy[name];
  return copy;
}

function body(
  attempts: readonly Record<string, unknown>[] = [attempt()],
  overrides: Record<string, unknown> = {}
): string {
  return JSON.stringify({
    schema_id: JOB_EXECUTION_ATTEMPT_LIST_RESPONSE_SCHEMA_ID,
    job_ref: "job:one",
    attempts,
    next_cursor: null,
    ...overrides
  });
}

function jsonResponse(responseBody: string): Response {
  return publicApiResponse(responseBody, {
    status: 200,
    headers: { "content-type": "application/json", "cache-control": "no-store" }
  });
}

function problem(status: number, title: string): Response {
  return publicApiResponse(JSON.stringify({
    status,
    title,
    type: "urn:nmr-api:problem:test",
    instance: "urn:nmr-api:request:test",
    request_id: "request:test"
  }), {
    status,
    headers: {
      "content-type": "application/problem+json",
      "cache-control": "no-store",
      "x-request-id": "request:test"
    }
  });
}

describe("Job ExecutionAttempt list API boundary", () => {
  it("builds and executes the exact signed bodyless GET", async () => {
    expect(buildJobExecutionAttemptListUrl(apiClient, {
      jobRef: JOB_REF,
      limit: 3,
      cursor: testExecutionAttemptListCursor("bmV4dA")
    })).toBe(
      "https://api.example.test/v1/jobs/job:one/execution-attempts?limit=3&cursor=bmV4dA"
    );
    const fetchImpl = vi.fn(async () => jsonResponse(body()));
    await expect(runJobExecutionAttemptList(request(), fetchImpl))
      .resolves.toMatchObject({ status: "success", httpStatus: 200 });
    expect(fetchImpl).toHaveBeenCalledWith(DEFAULT_URL, {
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

  it("decodes every admitted state without mirroring request scope", async () => {
    const attempts = [
      attempt({
        state: "in_progress",
        provider_condition: {
          code: "capacity_wait",
          observed_at: "2026-07-30T10:06:00Z"
        }
      }),
      attempt({
        execution_attempt_ref: `execution_attempt:sha256:${"b".repeat(64)}`
      }),
      attempt({
        execution_attempt_ref: `execution_attempt:sha256:${"c".repeat(64)}`,
        state: "expired"
      }),
      attempt({
        execution_attempt_ref: `execution_attempt:sha256:${"d".repeat(64)}`,
        state: "failed",
        provider_failure: {
          code: "calculation_failed",
          message: "Provider diagnostic\nkept verbatim"
        }
      })
    ];
    const decodedPages = await Promise.all(
      [attempts.slice(0, 3), attempts.slice(3)].map(async (page) => {
        const result = await runJobExecutionAttemptList(
          request(),
          vi.fn(async () => jsonResponse(body(page)))
        );
        expect(result.status).toBe("success");
        if (result.status !== "success") {
          throw new Error("Expected an admitted ExecutionAttempt page.");
        }
        return result.response;
      })
    );
    expect(decodedPages.flatMap((page) => page.attempts)).toEqual([
      {
        executionAttemptRef: ATTEMPT_REF,
        providerRef: "provider:one",
        state: "in_progress",
        startedAt: "2026-07-30T10:00:00Z",
        updatedAt: "2026-07-30T10:05:00Z",
        providerCondition: {
          code: "capacity_wait",
          observedAt: "2026-07-30T10:06:00Z"
        }
      },
      {
        executionAttemptRef: `execution_attempt:sha256:${"b".repeat(64)}`,
        providerRef: "provider:one",
        state: "succeeded",
        startedAt: "2026-07-30T10:00:00Z",
        updatedAt: "2026-07-30T10:05:00Z",
        providerCondition: null
      },
      {
        executionAttemptRef: `execution_attempt:sha256:${"c".repeat(64)}`,
        providerRef: "provider:one",
        state: "expired",
        startedAt: "2026-07-30T10:00:00Z",
        updatedAt: "2026-07-30T10:05:00Z",
        providerCondition: null
      },
      {
        executionAttemptRef: `execution_attempt:sha256:${"d".repeat(64)}`,
        providerRef: "provider:one",
        state: "failed",
        startedAt: "2026-07-30T10:00:00Z",
        updatedAt: "2026-07-30T10:05:00Z",
        providerCondition: null,
        providerFailure: {
          code: "calculation_failed",
          message: "Provider diagnostic\nkept verbatim"
        }
      }
    ]);
    const firstPage = decodedPages[0];
    if (firstPage === undefined) throw new Error("Expected an attempt page.");
    expect(Object.keys(firstPage)).toEqual(["attempts", "nextCursor"]);
    expect(Object.isFrozen(firstPage)).toBe(true);
    expect(Object.isFrozen(firstPage.attempts)).toBe(true);
    expect(Object.isFrozen(firstPage.attempts[0])).toBe(true);
    expect(Object.isFrozen(
      firstPage.attempts[0]?.providerCondition
    )).toBe(true);
  });

  it("accepts an in-progress null condition and whitespace failure text", async () => {
    await expect(runJobExecutionAttemptList(
      request(),
      vi.fn(async () => jsonResponse(body([
        attempt({ state: "in_progress" }),
        attempt({
          execution_attempt_ref: `execution_attempt:sha256:${"b".repeat(64)}`,
          state: "failed",
          provider_failure: { code: "failed", message: " \n " }
        })
      ])))
    )).resolves.toMatchObject({ status: "success" });
  });

  it.each([
    ["invalid JSON", "not-json"],
    ["duplicate JSON name", `{"schema_id":"${JOB_EXECUTION_ATTEMPT_LIST_RESPONSE_SCHEMA_ID}","schema_id":"${JOB_EXECUTION_ATTEMPT_LIST_RESPONSE_SCHEMA_ID}","job_ref":"job:one","attempts":[],"next_cursor":null}`],
    ["wrong schema", body([], { schema_id: "wrong" })],
    ["wrong Job", body([], { job_ref: "job:other" })],
    ["extra envelope key", body([], { extra: true })],
    ["invalid cursor", body([], { next_cursor: "bad cursor" })],
    ["non-array attempts", body([], { attempts: {} })],
    ["invalid attempt ref", body([attempt({ execution_attempt_ref: "bad" })])],
    ["invalid provider ref", body([attempt({ provider_ref: "bad" })])],
    ["invalid state", body([attempt({ state: "queued" })])],
    ["invalid start", body([attempt({ started_at: "today" })])],
    ["invalid update", body([attempt({ updated_at: "today" })])],
    ["missing item key", body([without(attempt(), "provider_condition")])],
    ["extra item key", body([attempt({ extra: true })])],
    ["terminal condition", body([attempt({ provider_condition: { code: "wait", observed_at: "2026-07-30T10:04:00Z" } })])],
    ["failed without failure", body([attempt({ state: "failed" })])],
    ["failed with condition", body([attempt({ state: "failed", provider_condition: { code: "wait", observed_at: "2026-07-30T10:04:00Z" }, provider_failure: { code: "failed", message: "message" } })])],
    ["success with failure", body([attempt({ provider_failure: { code: "failed", message: "message" } })])],
    ["expired with condition", body([attempt({ state: "expired", provider_condition: { code: "wait", observed_at: "2026-07-30T10:04:00Z" } })])],
    ["expired with failure", body([attempt({ state: "expired", provider_failure: { code: "failed", message: "message" } })])],
    ["in progress with failure", body([attempt({ state: "in_progress", provider_failure: { code: "failed", message: "message" } })])],
    ["bad condition code", body([attempt({ state: "in_progress", provider_condition: { code: "Bad code", observed_at: "2026-07-30T10:04:00Z" } })])],
    ["bad condition time", body([attempt({ state: "in_progress", provider_condition: { code: "wait", observed_at: "today" } })])],
    ["extra condition key", body([attempt({ state: "in_progress", provider_condition: { code: "wait", observed_at: "2026-07-30T10:04:00Z", extra: true } })])],
    ["missing condition key", body([attempt({ state: "in_progress", provider_condition: { code: "wait" } })])],
    ["bad failure code", body([attempt({ state: "failed", provider_failure: { code: "Bad code", message: "message" } })])],
    ["empty failure message", body([attempt({ state: "failed", provider_failure: { code: "failed", message: "" } })])],
    ["NUL failure message", body([attempt({ state: "failed", provider_failure: { code: "failed", message: "bad\0message" } })])],
    ["surrogate failure message", body([attempt({ state: "failed", provider_failure: { code: "failed", message: "\ud800" } })])],
    ["long failure message", body([attempt({ state: "failed", provider_failure: { code: "failed", message: "x".repeat(1025) } })])],
    ["extra failure key", body([attempt({ state: "failed", provider_failure: { code: "failed", message: "message", extra: true } })])],
    ["missing failure key", body([attempt({ state: "failed", provider_failure: { code: "failed" } })])],
    ["duplicate attempt ref", body([attempt(), attempt()])]
  ])("rejects malformed success: %s", async (_name, responseBody) => {
    await expect(runJobExecutionAttemptList(
      request(),
      vi.fn(async () => jsonResponse(responseBody))
    )).resolves.toMatchObject({ status: "malformed-success", httpStatus: 200 });
  });

  it("rejects a page larger than the signed request limit", async () => {
    const overLimit = [
      attempt(),
      attempt({ execution_attempt_ref: `execution_attempt:sha256:${"b".repeat(64)}` })
    ];
    await expect(runJobExecutionAttemptList(
      await signedTestGet(
        "https://api.example.test/v1/jobs/job:one/execution-attempts?limit=1"
      ),
      vi.fn(async () => jsonResponse(body(overLimit)))
    )).resolves.toMatchObject({ status: "malformed-success" });
  });

  it.each([
    "https://api.example.test/v1/jobs/job:one/execution-attempts?limit=1&limit=2",
    "https://api.example.test/v1/jobs/job:one/execution-attempts?cursor=a&cursor=b",
    "https://api.example.test/v1/jobs/job:one/execution-attempts?unknown=x",
    "https://api.example.test/v1/jobs/not-a-ref/execution-attempts",
    "https://api.example.test/v1/jobs/job%3Aone/execution-attempts",
    "https://api.example.test/v1/jobs/job:one/execution-attempts#fragment"
  ])("rejects invalid signed scope before fetch: %s", async (url) => {
    const fetchImpl = vi.fn();
    await expect((async () => runJobExecutionAttemptList(
      await signedTestGet(url),
      fetchImpl
    ))()).rejects.toThrow();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("preserves safe transport outcomes without exception text", async () => {
    await expect(runJobExecutionAttemptList(
      request(),
      vi.fn(async () => problem(401, "Authentication failed"))
    )).resolves.toMatchObject({ status: "authentication-failure" });
    await expect(runJobExecutionAttemptList(
      request(),
      vi.fn(async () => problem(403, "Authorization denied"))
    )).resolves.toMatchObject({ status: "problem" });
    await expect(runJobExecutionAttemptList(
      request(),
      vi.fn(async () => { throw new TypeError("secret"); })
    )).resolves.toEqual({
      status: "network-error",
      message: "Job-execution-attempt-list request failed."
    });
    await expect(runJobExecutionAttemptList(
      request(),
      vi.fn(async () => publicApiResponse("x", {
        status: 200,
        headers: {
          "content-type": "application/json",
          "cache-control": "no-store",
          "content-length": "1048577"
        }
      }))
    )).resolves.toMatchObject({ status: "response-too-large", httpStatus: 200 });
  });

  it("maps the shared transport deadline", async () => {
    vi.useFakeTimers();
    try {
      const pending = runJobExecutionAttemptList(
        request(),
        vi.fn((_input, init) => new Promise<Response>((_resolve, reject) =>
          init?.signal?.addEventListener(
            "abort",
            () => reject(init.signal?.reason)
          )
        ))
      );
      await vi.advanceTimersByTimeAsync(30_000);
      await expect(pending).resolves.toEqual({
        status: "timeout",
        message: "Job-execution-attempt-list request timed out."
      });
    } finally {
      vi.useRealTimers();
    }
  });
});
