import { projectRef } from "../helpers/public-api-refs";
import { describe, expect, it, vi } from "vitest";

import { createApiClient } from "../../../src/api/client";
import {
  JOB_CREATE_RESPONSE_SCHEMA_ID,
  JOB_LIST_RESPONSE_SCHEMA_ID
} from "../../../src/api/contract";
import {
  buildJobListUrl,
  runJobList,
  type SignedJobListRequest
} from "../../../src/api/job-list";
import { testJobListCursor } from "../helpers/list-cursor-token";
import { publicApiResponse } from "../helpers/public-api-response";
import { signedTestGet } from "../helpers/signed-request";

const apiClient = createApiClient({
  nmrApiOrigin: "https://api.example.test"
});

const REQUEST_FINGERPRINT =
  "sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const SPECIFICATION_FINGERPRINT =
  "sha256:abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789";
const DEFAULT_REQUEST_URL =
  "https://api.example.test/v1/jobs?project_ref=project%3Aalpha";
const defaultRequest = await signedTestGet(DEFAULT_REQUEST_URL);

function signedJobListRequest(): SignedJobListRequest {
  return defaultRequest;
}

function validJobListResponse(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    schema_id: JOB_LIST_RESPONSE_SCHEMA_ID,
    project_ref: "project:alpha",
    jobs: [jobSnapshot(1)],
    next_cursor: "bmV4dA",
    ...overrides
  });
}

function invalidUtf8Json(jsonText: string): Uint8Array {
  const bytes = new TextEncoder().encode(jsonText);
  const marker = bytes.indexOf("~".charCodeAt(0));
  if (marker < 0) throw new Error("Invalid UTF-8 test body requires a marker.");
  bytes[marker] = 0xff;
  return bytes;
}

function jobSnapshot(index: number, projectRef = "project:alpha") {
  const suffix = index === 1 ? "one" : String(index);
  return {
    actor_ref: "principal:one",
    created_at: "2026-07-09T12:00:00Z",
    description: "Proton reference calculation",
    analysis_kind_ref: "nmr",
    job_ref: `job:${suffix}`,
    operation_ref: `operation:${suffix}`,
    project_ref: projectRef,
    request_fingerprint: REQUEST_FINGERPRINT,
    specification_fingerprint: SPECIFICATION_FINGERPRINT,
    state: "submitted"
  };
}

describe("job-list API transport", () => {
  it("builds the contract-owned bodyless GET request URL", () => {
    expect(
      buildJobListUrl(apiClient, {
        projectRef: projectRef("project:alpha"),
        limit: 25,
        cursor: testJobListCursor("bmV4dA")
      })
    ).toBe(
      "https://api.example.test/v1/jobs?project_ref=project%3Aalpha&limit=25&cursor=bmV4dA"
    );
  });

  it("sends an already signed bodyless GET request with strict fetch options", async () => {
    const request = await signedTestGet(
      "https://api.example.test/v1/jobs?project_ref=project%3Aalpha&limit=25&cursor=bmV4dA"
    );
    const fetchImpl = vi.fn(
      async () =>
        publicApiResponse(validJobListResponse(), {
          status: 200,
          headers: { "content-type": "application/json", "cache-control": "no-store" }
        })
    );

    await expect(
      runJobList(
        request,
        fetchImpl
      )
    ).resolves.toMatchObject({
      status: "success",
      httpStatus: 200
    });

    expect(fetchImpl).toHaveBeenCalledWith(
      "https://api.example.test/v1/jobs?project_ref=project%3Aalpha&limit=25&cursor=bmV4dA",
      {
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
      }
    );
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
        runJobList(
          { ...signedJobListRequest(), signal: controller.signal },
          fetchImpl
        )
      ).rejects.toMatchObject({ name: "AbortError" });
    }
  );

  it("decodes the usable public JobListResponseV1 shape for UI use", async () => {
    const fetchImpl = vi.fn(
      async () =>
        publicApiResponse(validJobListResponse({ next_cursor: null }), {
          status: 200,
          headers: { "content-type": "application/json", "cache-control": "no-store" }
        })
    );

    const result = await runJobList(signedJobListRequest(), fetchImpl);

    expect(result).toEqual({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: JOB_LIST_RESPONSE_SCHEMA_ID,
        projectRef: "project:alpha",
        nextCursor: null,
        jobs: [
          {
            actorRef: "principal:one",
            createdAt: "2026-07-09T12:00:00Z",
            description: "Proton reference calculation",
            analysisKindRef: "nmr",
            jobRef: "job:one",
            operationRef: "operation:one",
            projectRef: "project:alpha",
            requestFingerprint: REQUEST_FINGERPRINT,
            specificationFingerprint: SPECIFICATION_FINGERPRINT,
            state: "submitted"
          }
        ]
      }
    });
    expect(result.status === "success" && Object.isFrozen(result.response.jobs[0]))
      .toBe(true);
    expect(result.status === "success" && Object.isFrozen(result.response))
      .toBe(true);
    expect(result.status === "success" && Object.isFrozen(result.response.jobs))
      .toBe(true);
  });

  it("derives response correlation from the actual signed URL", async () => {
    const fetchImpl = vi.fn(
      async () =>
        publicApiResponse(
          validJobListResponse({
            project_ref: "project:beta",
            jobs: [jobSnapshot(1, "project:beta")]
          }),
          {
            status: 200,
            headers: { "content-type": "application/json", "cache-control": "no-store" }
          }
        )
    );

    await expect(
      runJobList(
        await signedTestGet(
          "https://api.example.test/v1/jobs?project_ref=project%3Abeta"
        ),
        fetchImpl
      )
    ).resolves.toMatchObject({
      status: "success",
      response: { projectRef: "project:beta" }
    });
  });

  it.each([
    ["missing project_ref", "limit=1"],
    ["blank project_ref", "project_ref="],
    [
      "duplicate project_ref",
      "project_ref=project%3Aalpha&project_ref=project%3Abeta"
    ],
    ["blank limit", "project_ref=project%3Aalpha&limit="],
    ["zero limit", "project_ref=project%3Aalpha&limit=0"],
    ["oversized limit", "project_ref=project%3Aalpha&limit=101"],
    ["noncanonical limit", "project_ref=project%3Aalpha&limit=01"],
    [
      "duplicate limit",
      "project_ref=project%3Aalpha&limit=1&limit=2"
    ],
    ["blank cursor", "project_ref=project%3Aalpha&cursor="],
    ["invalid cursor", "project_ref=project%3Aalpha&cursor=next%20page"],
    [
      "duplicate cursor",
      "project_ref=project%3Aalpha&cursor=one&cursor=two"
    ],
    ["unknown field", "project_ref=project%3Aalpha&extra=value"]
  ])("rejects a signed URL with %s before transport", async (_name, query) => {
    const fetchImpl = vi.fn();

    await expect(
      runJobList(
        await signedTestGet(`https://api.example.test/v1/jobs?${query}`),
        fetchImpl
      )
    ).rejects.toThrow("Signed Job-list request");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each([
    "https://api.example.test/v1/projects?project_ref=project%3Aalpha",
    "https://api.example.test/v1/jobs?project_ref=project%3Aalpha#fragment"
  ])("rejects a signed URL outside the exact Job-list route: %s", async (url) => {
    const fetchImpl = vi.fn();
    await expect((async () =>
      runJobList(await signedTestGet(url), fetchImpl)
    )()).rejects.toThrow();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each([
    ["the default limit", "project_ref=project%3Aalpha", 51],
    ["the signed requested limit", "project_ref=project%3Aalpha&limit=1", 2]
  ])("rejects a success page exceeding %s", async (_name, query, count) => {
    const fetchImpl = vi.fn(
      async () =>
        publicApiResponse(
          validJobListResponse({
            jobs: Array.from({ length: count }, (_, index) =>
              jobSnapshot(index + 1)
            )
          }),
          {
            status: 200,
            headers: { "content-type": "application/json", "cache-control": "no-store" }
          }
        )
    );

    await expect(
      runJobList(
        await signedTestGet(`https://api.example.test/v1/jobs?${query}`),
        fetchImpl
      )
    ).resolves.toMatchObject({ status: "malformed-success" });
  });

  it.each([
    ["invalid JSON", "not-json"],
    [
      "wrong schema",
      validJobListResponse({ schema_id: JOB_CREATE_RESPONSE_SCHEMA_ID })
    ],
    ["wrong project", validJobListResponse({ project_ref: "project:other" })],
    ["extra top-level key", validJobListResponse({ extra: "unexpected" })],
    ["missing jobs array", validJobListResponse({ jobs: undefined })],
    [
      "duplicate Job reference",
      validJobListResponse({
        jobs: [
          jobSnapshot(1),
          { ...jobSnapshot(2), job_ref: "job:one" }
        ]
      })
    ],
    [
      "duplicate Job operation reference",
      validJobListResponse({
        jobs: [
          jobSnapshot(1),
          { ...jobSnapshot(2), operation_ref: "operation:one" }
        ]
      })
    ],
    ["bad next cursor", validJobListResponse({ next_cursor: 123 })],
    [
      "invalid Job description",
      validJobListResponse({
        jobs: [{ ...jobSnapshot(1), description: "" }]
      })
    ],
    [
      "invalid next cursor token",
      validJobListResponse({ next_cursor: "next page" })
    ],
    [
      "missing job analysis kind ref",
      validJobListResponse({
        jobs: [
          {
            actor_ref: "principal:one",
            created_at: "2026-07-09T12:00:00Z",
            description: "Proton reference calculation",
            job_ref: "job:one",
            operation_ref: "operation:one",
            project_ref: "project:alpha",
            request_fingerprint: REQUEST_FINGERPRINT,
            specification_fingerprint: SPECIFICATION_FINGERPRINT,
            state: "submitted"
          }
        ]
      })
    ],
    [
      "extra job key",
      validJobListResponse({
        jobs: [
          {
            actor_ref: "principal:one",
            created_at: "2026-07-09T12:00:00Z",
            description: "Proton reference calculation",
            analysis_kind_ref: "nmr",
            job_ref: "job:one",
            operation_ref: "operation:one",
            project_ref: "project:alpha",
            request_fingerprint: REQUEST_FINGERPRINT,
            specification_fingerprint: SPECIFICATION_FINGERPRINT,
            state: "submitted",
            extra: "unexpected"
          }
        ]
      })
    ],
    [
      "bad job state",
      validJobListResponse({
        jobs: [
          {
            actor_ref: "principal:one",
            created_at: "2026-07-09T12:00:00Z",
            description: "Proton reference calculation",
            job_ref: "job:one",
            operation_ref: "operation:one",
            project_ref: "project:alpha",
            request_fingerprint: REQUEST_FINGERPRINT,
            specification_fingerprint: SPECIFICATION_FINGERPRINT,
            state: "running"
          }
        ]
      })
    ],
    [
      "wrong job project",
      validJobListResponse({
        jobs: [
          {
            actor_ref: "principal:one",
            created_at: "2026-07-09T12:00:00Z",
            description: "Proton reference calculation",
            analysis_kind_ref: "nmr",
            job_ref: "job:one",
            operation_ref: "operation:one",
            project_ref: "project:other",
            request_fingerprint: REQUEST_FINGERPRINT,
            specification_fingerprint: SPECIFICATION_FINGERPRINT,
            state: "submitted"
          }
        ]
      })
    ],
    [
      "public text whitespace and control drift",
      validJobListResponse({
        project_ref: "project:alpha ",
        jobs: [
          {
            actor_ref: "principal:\u200Bone",
            created_at: "2026-07-09T12:00:00Z",
            description: "Proton reference calculation",
            analysis_kind_ref: "nmr",
            job_ref: "job:one",
            operation_ref: "operation:one",
            project_ref: "project:alpha ",
            request_fingerprint: REQUEST_FINGERPRINT,
            specification_fingerprint: SPECIFICATION_FINGERPRINT,
            state: "submitted"
          }
        ]
      })
    ],
    ...[
      ["soft hyphen", "principal:\u00ADone"],
      ["arabic letter mark", "principal:\u061Cone"],
      ["interlinear annotation controls", "principal:\uFFF9one\uFFFAalias\uFFFB"]
    ].map(([name, actorRef]) => [
      `public text excludes ${name}`,
      validJobListResponse({
        jobs: [
          {
            actor_ref: actorRef,
            created_at: "2026-07-09T12:00:00Z",
            description: "Proton reference calculation",
            analysis_kind_ref: "nmr",
            job_ref: "job:one",
            operation_ref: "operation:one",
            project_ref: "project:alpha",
            request_fingerprint: REQUEST_FINGERPRINT,
            specification_fingerprint: SPECIFICATION_FINGERPRINT,
            state: "submitted"
          }
        ]
      })
    ]),
    [
      "bad request fingerprint",
      validJobListResponse({
        jobs: [
          {
            actor_ref: "principal:one",
            created_at: "2026-07-09T12:00:00Z",
            description: "Proton reference calculation",
            analysis_kind_ref: "nmr",
            job_ref: "job:one",
            operation_ref: "operation:one",
            project_ref: "project:alpha",
            request_fingerprint: "sha256:request",
            specification_fingerprint: SPECIFICATION_FINGERPRINT,
            state: "submitted"
          }
        ]
      })
    ],
    [
      "bad specification fingerprint",
      validJobListResponse({
        jobs: [
          {
            actor_ref: "principal:one",
            created_at: "2026-07-09T12:00:00Z",
            description: "Proton reference calculation",
            analysis_kind_ref: "nmr",
            job_ref: "job:one",
            operation_ref: "operation:one",
            project_ref: "project:alpha",
            request_fingerprint: REQUEST_FINGERPRINT,
            specification_fingerprint: "sha256:specification",
            state: "submitted"
          }
        ]
      })
    ],
    [
      "bad created at",
      validJobListResponse({
        jobs: [
          {
            actor_ref: "principal:one",
            created_at: "not-a-date",
            description: "Proton reference calculation",
            analysis_kind_ref: "nmr",
            job_ref: "job:one",
            operation_ref: "operation:one",
            project_ref: "project:alpha",
            request_fingerprint: REQUEST_FINGERPRINT,
            specification_fingerprint: SPECIFICATION_FINGERPRINT,
            state: "submitted"
          }
        ]
      })
    ],
    [
      "impossible created at calendar date",
      validJobListResponse({
        jobs: [
          {
            actor_ref: "principal:one",
            created_at: "2026-02-31T12:00:00Z",
            description: "Proton reference calculation",
            analysis_kind_ref: "nmr",
            job_ref: "job:one",
            operation_ref: "operation:one",
            project_ref: "project:alpha",
            request_fingerprint: REQUEST_FINGERPRINT,
            specification_fingerprint: SPECIFICATION_FINGERPRINT,
            state: "submitted"
          }
        ]
      })
    ],
    [
      "impossible created at time",
      validJobListResponse({
        jobs: [
          {
            actor_ref: "principal:one",
            created_at: "2026-07-09T24:00:00Z",
            description: "Proton reference calculation",
            analysis_kind_ref: "nmr",
            job_ref: "job:one",
            operation_ref: "operation:one",
            project_ref: "project:alpha",
            request_fingerprint: REQUEST_FINGERPRINT,
            specification_fingerprint: SPECIFICATION_FINGERPRINT,
            state: "submitted"
          }
        ]
      })
    ]
  ])("returns an explicit problem for malformed 2xx JSON: %s", async (_name, body) => {
    const fetchImpl = vi.fn(
      async () =>
        publicApiResponse(body, {
          status: 200,
          headers: { "content-type": "application/json", "cache-control": "no-store" }
        })
    );

    await expect(
      runJobList(signedJobListRequest(), fetchImpl)
    ).resolves.toEqual({
      status: "malformed-success",
      httpStatus: 200,
      problem: {
        status: 200,
        title: "Malformed job-list response"
      }
    });
  });

  it.each([
    [
      "wrong media type",
      () => publicApiResponse(validJobListResponse(), {
        status: 200,
        headers: { "content-type": "text/html" }
      })
    ],
    [
      "invalid UTF-8",
      () => publicApiResponse(
        invalidUtf8Json(validJobListResponse({
          jobs: [{ ...jobSnapshot(1), actor_ref: "principal:~" }]
        })),
        {
          status: 200,
          headers: { "content-type": "application/json", "cache-control": "no-store" }
        }
      )
    ]
  ])("rejects a malformed success representation: %s", async (_name, response) => {
    await expect(
      runJobList(signedJobListRequest(), vi.fn(async () => response()))
    ).resolves.toEqual({
      status: "malformed-success",
      httpStatus: 200,
      problem: { status: 200, title: "Malformed job-list response" }
    });
  });

  it("distinguishes authentication failure from authorization denial", async () => {
    const authFailure = vi.fn(
      async () =>
        publicApiResponse(
          JSON.stringify({
            status: 401,
            title: "Request authentication failed",
            type: "urn:nmr-api:problem:authentication-failed",
            instance: "urn:nmr-api:request:req-401",
            request_id: "req-401"
          }),
          {
            status: 401,
            headers: { "content-type": "application/problem+json", "cache-control": "no-store", "x-request-id": "req-401" }
          }
        )
    );
    const authorizationDenied = vi.fn(
      async () =>
        publicApiResponse(
          JSON.stringify({
            status: 403,
            title: "Authorization denied",
            type: "urn:nmr-api:problem:authorization-denied",
            instance: "urn:nmr-api:request:req-403",
            request_id: "req-403"
          }),
          {
            status: 403,
            headers: { "content-type": "application/problem+json", "cache-control": "no-store", "x-request-id": "req-403" }
          }
        )
    );

    await expect(
      runJobList(signedJobListRequest(), authFailure)
    ).resolves.toEqual({
      status: "authentication-failure",
      httpStatus: 401,
      problem: {
        status: 401,
        title: "Request authentication failed",
        type: "urn:nmr-api:problem:authentication-failed",
        requestId: "req-401"
      },
      problemSource: "problem-json"
    });
    await expect(
      runJobList(signedJobListRequest(), authorizationDenied)
    ).resolves.toEqual({
      status: "problem",
      httpStatus: 403,
      problem: {
        status: 403,
        title: "Authorization denied",
        type: "urn:nmr-api:problem:authorization-denied",
        requestId: "req-403"
      },
      problemSource: "problem-json"
    });
  });

  it("classifies generic API problems and network errors without over-classifying", async () => {
    const serverProblem = vi.fn(
      async () =>
        publicApiResponse("<h1>bad gateway</h1>", {
          status: 502,
          headers: { "content-type": "text/html" }
        })
    );
    const networkFailure = vi.fn(async () => {
      throw new TypeError(
        "Failed to fetch https://api.example.test/v1/jobs?project_ref=project%3Aalpha&cursor=leaky_cursor key=credential:test-ed25519 signature sig-abc=:YWJjZGVm:"
      );
    });

    await expect(
      runJobList(signedJobListRequest(), serverProblem)
    ).resolves.toEqual({
      status: "problem",
      httpStatus: 502,
      problem: { status: 502, title: "HTTP 502" },
      problemSource: "fallback",
      contractIssues: ["cache-control", "content-type", "request-id"]
    });
    await expect(
      runJobList(signedJobListRequest(), networkFailure)
    ).resolves.toEqual({
      status: "network-error",
      message: "Job-list request failed."
    });
  });

  it("maps successful response body rejection to the existing network error", async () => {
    const response = publicApiResponse(new ReadableStream({
      start(controller) {
        controller.error(new Error("body read failed"));
      }
    }), {
      status: 200,
      headers: { "content-type": "application/json", "cache-control": "no-store" }
    });
    const fetchImpl = vi.fn(async () => response);

    await expect(
      runJobList(signedJobListRequest(), fetchImpl)
    ).resolves.toEqual({
      status: "network-error",
      message: "Job-list request failed."
    });
  });

  it("maps the transport deadline to a safe job-list timeout", async () => {
    vi.useFakeTimers();
    try {
      const pending = runJobList(
        signedJobListRequest(),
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
        message: "Job-list request timed out."
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("rethrows an abort during successful response body read", async () => {
    const controller = new AbortController();
    const abort = new DOMException("The operation was aborted.", "AbortError");
    const fetchImpl = vi.fn(async (_input: string | URL | Request, init?: RequestInit) =>
      publicApiResponse(new ReadableStream({
        start(streamController) {
          init?.signal?.addEventListener(
            "abort",
            () => streamController.error(init.signal?.reason),
            { once: true }
          );
          controller.abort(abort);
        }
      }), {
        status: 200,
        headers: { "content-type": "application/json", "cache-control": "no-store" }
      })
    );

    await expect(
      runJobList(
        { ...signedJobListRequest(), signal: controller.signal },
        fetchImpl
      )
    ).rejects.toBe(abort);
  });
});
