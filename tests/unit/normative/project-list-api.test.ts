import { describe, expect, it, vi } from "vitest";

import { createApiClient } from "../../../src/api/client";
import { PROJECT_LIST_RESPONSE_SCHEMA_ID } from "../../../src/api/contract";
import {
  buildProjectListUrl,
  runProjectList,
  type SignedProjectListRequest
} from "../../../src/api/project-list";
import { testProjectListCursor } from "../helpers/list-cursor-token";
import { publicApiResponse } from "../helpers/public-api-response";
import { signedTestGet } from "../helpers/signed-request";

const apiClient = createApiClient({ nmrApiOrigin: "https://api.example.test" });
const DEFAULT_REQUEST_URL = "https://api.example.test/v1/projects";
const defaultRequest = await signedTestGet(DEFAULT_REQUEST_URL);

function request(): SignedProjectListRequest {
  return defaultRequest;
}

function body(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    schema_id: PROJECT_LIST_RESPONSE_SCHEMA_ID,
    projects: [{ project_ref: "project:alpha", description: "Alpha" }],
    next_cursor: null,
    ...overrides
  });
}

describe("project-list API boundary", () => {
  it("builds the contract-owned URL and decodes the exact response", async () => {
    const url = buildProjectListUrl(apiClient, {
      limit: 10,
      cursor: testProjectListCursor("next")
    });
    expect(url).toBe("https://api.example.test/v1/projects?limit=10&cursor=next");
    const fetchImpl = vi.fn(async () =>
      publicApiResponse(body(), {
        status: 200,
        headers: { "content-type": "application/json", "cache-control": "no-store" }
      })
    );
    const result = await runProjectList(await signedTestGet(url), fetchImpl);
    expect(result).toEqual({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: PROJECT_LIST_RESPONSE_SCHEMA_ID,
        projects: [{ projectRef: "project:alpha" }],
        nextCursor: null
      }
    });
    if (result.status !== "success") throw new Error("Expected Project list.");
    expect(Object.isFrozen(result.response)).toBe(true);
    expect(Object.isFrozen(result.response.projects)).toBe(true);
    expect(Object.isFrozen(result.response.projects[0])).toBe(true);
  });

  it("rejects a response larger than the signed page limit", async () => {
    const responseBody = body({
      projects: [
        { project_ref: "project:alpha", description: "Alpha" },
        { project_ref: "project:beta", description: "Beta" }
      ]
    });
    await expect(
      runProjectList(
        await signedTestGet("https://api.example.test/v1/projects?limit=1"),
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
    "https://api.example.test/v1/jobs",
    "https://api.example.test/v1/projects?unknown=1",
    "https://api.example.test/v1/projects?limit=1&limit=2",
    "https://api.example.test/v1/projects?cursor=not%20a%20token"
  ])("fails before fetch for an invalid signed URL: %s", async (url) => {
    const fetchImpl = vi.fn();
    await expect(runProjectList(await signedTestGet(url), fetchImpl)).rejects.toThrow();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each([
    ["invalid JSON", "not-json"],
    ["wrong schema", body({ schema_id: "wrong" })],
    ["extra envelope key", body({ extra: true })],
    ["invalid cursor", body({ next_cursor: "next page" })],
    [
      "oversized page",
      body({
        projects: Array.from({ length: 26 }, (_, index) => ({
          project_ref: `project:item-${index}`,
          description: ""
        }))
      })
    ],
    ["invalid ProjectRef", body({
      projects: [{ project_ref: "alpha", description: "Alpha" }]
    })],
    ["invalid description", body({
      projects: [{ project_ref: "project:alpha", description: "\0" }]
    })],
    [
      "duplicate Project identity",
      body({
        projects: [
          { project_ref: "project:alpha", description: "Alpha" },
          { project_ref: "project:alpha", description: "Alpha again" }
        ]
      })
    ],
    [
      "extra item key",
      body({
        projects: [{
          project_ref: "project:alpha",
          description: "Alpha",
          name: "Alpha"
        }]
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
    await expect(runProjectList(request(), fetchImpl)).resolves.toEqual({
      status: "malformed-success",
      httpStatus: 200,
      problem: { status: 200, title: "Malformed project-list response" }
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
      runProjectList(request(), response(401, "Invalid signature"))
    ).resolves.toMatchObject({ status: "authentication-failure", httpStatus: 401 });
    await expect(
      runProjectList(
        request(),
        response(403, "Authorization denied")
      )
    ).resolves.toMatchObject({ status: "problem", httpStatus: 403 });
    await expect(
      runProjectList(request(), response(503, "Unavailable"))
    ).resolves.toMatchObject({ status: "problem", httpStatus: 503 });
    await expect(
      runProjectList(
        request(),
        vi.fn(async () => {
          throw new TypeError("secret-bearing failure");
        })
      )
    ).resolves.toEqual({
      status: "network-error",
      message: "Project-list request failed."
    });
  });

  it("does not misreport a decoder defect as malformed server data", async () => {
    const responseBody = body();
    const parser = vi.spyOn(JSON, "parse").mockImplementationOnce(() => {
      throw new Error("decoder defect");
    });
    try {
      await expect(runProjectList(
        request(),
        vi.fn(async () => publicApiResponse(responseBody, {
          status: 200,
          headers: { "content-type": "application/json", "cache-control": "no-store" }
        }))
      )).rejects.toThrow("decoder defect");
    } finally {
      parser.mockRestore();
    }
  });

  it("rethrows fetch cancellation instead of mapping it to network-error", async () => {
    const controller = new AbortController();
    controller.abort();
    const fetchImpl = vi.fn(async () => {
      throw new DOMException("The operation was aborted.", "AbortError");
    });

    await expect(
      runProjectList({ ...request(), signal: controller.signal }, fetchImpl)
    ).rejects.toMatchObject({ name: "AbortError" });
  });

  it("maps the transport deadline to a safe Project-list timeout", async () => {
    vi.useFakeTimers();
    try {
      const pending = runProjectList(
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
        message: "Project-list request timed out."
      });
    } finally {
      vi.useRealTimers();
    }
  });
});
