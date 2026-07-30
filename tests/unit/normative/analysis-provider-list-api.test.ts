import { describe, expect, it, vi } from "vitest";

import {
  buildAnalysisProviderListUrl,
  runAnalysisProviderList,
  type SignedAnalysisProviderListRequest
} from "../../../src/api/analysis-provider-list";
import { ANALYSIS_PROVIDER_LIST_RESPONSE_SCHEMA_ID } from "../../../src/api/contract";
import { createApiClient } from "../../../src/api/client";
import { analysisKindRef, projectRef } from "../helpers/public-api-refs";
import { publicApiResponse } from "../helpers/public-api-response";
import { signedTestGet } from "../helpers/signed-request";

const apiClient = createApiClient({ nmrApiOrigin: "https://api.example.test" });
const DEFAULT_URL =
  "https://api.example.test/v1/providers?project_ref=project%3Aalpha&analysis_kind_ref=nmr";
const defaultRequest = await signedTestGet(DEFAULT_URL);

function request(): SignedAnalysisProviderListRequest {
  return defaultRequest;
}

function provider(overrides: Record<string, unknown> = {}) {
  return {
    provider_ref: "provider:alpha",
    display_name: "Alpha",
    provider_description: "Provider description",
    offering_description: "NMR analysis",
    last_hello_at: "2026-07-30T10:00:00Z",
    ...overrides
  };
}

function body(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    schema_id: ANALYSIS_PROVIDER_LIST_RESPONSE_SCHEMA_ID,
    providers: [provider()],
    next_cursor: null,
    ...overrides
  });
}

function successResponse(responseBody = body()) {
  return publicApiResponse(responseBody, {
    status: 200,
    headers: { "content-type": "application/json", "cache-control": "no-store" }
  });
}

describe("analysis-provider-list API boundary", () => {
  it("builds the scoped URL and decodes an exact provider page", async () => {
    const url = buildAnalysisProviderListUrl(apiClient, {
      projectRef: projectRef("project:alpha"),
      analysisKindRef: analysisKindRef("nmr"),
      limit: 10
    });
    expect(url).toBe(`${DEFAULT_URL}&limit=10`);
    const result = await runAnalysisProviderList(
      await signedTestGet(url),
      vi.fn(async () => successResponse())
    );
    expect(result).toEqual({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: ANALYSIS_PROVIDER_LIST_RESPONSE_SCHEMA_ID,
        providers: [{
          providerRef: "provider:alpha",
          displayName: "Alpha",
          providerDescription: "Provider description",
          offeringDescription: "NMR analysis",
          lastHelloAt: "2026-07-30T10:00:00Z"
        }],
        nextCursor: null
      }
    });
    if (result.status !== "success") throw new Error("Expected provider list.");
    expect(Object.isFrozen(result.response)).toBe(true);
    expect(Object.isFrozen(result.response.providers)).toBe(true);
    expect(Object.isFrozen(result.response.providers[0])).toBe(true);
  });

  it("rejects a response larger than the signed page limit", async () => {
    const responseBody = body({
      providers: [provider(), provider({ provider_ref: "provider:beta" })]
    });
    const result = await runAnalysisProviderList(
      await signedTestGet(`${DEFAULT_URL}&limit=1`),
      vi.fn(async () => successResponse(responseBody))
    );
    expect(result).toMatchObject({ status: "malformed-success" });
  });

  it.each([
    "https://api.example.test/v1/projects",
    "https://api.example.test/v1/providers?analysis_kind_ref=nmr",
    `${DEFAULT_URL}&unknown=1`,
    `${DEFAULT_URL}&limit=1&limit=2`
  ])("fails before fetch for an invalid signed URL: %s", async (url) => {
    const fetchImpl = vi.fn();
    await expect(
      runAnalysisProviderList(await signedTestGet(url), fetchImpl)
    ).rejects.toThrow();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each([
    ["invalid JSON", "not-json"],
    ["wrong schema", body({ schema_id: "wrong" })],
    ["extra envelope key", body({ extra: true })],
    ["invalid cursor", body({ next_cursor: "not a cursor" })],
    ["invalid provider ref", body({ providers: [provider({ provider_ref: "alpha" })] })],
    ["empty display name", body({ providers: [provider({ display_name: "" })] })],
    ["NUL description", body({ providers: [provider({ provider_description: "bad\u0000text" })] })],
    ["long offering", body({ providers: [provider({ offering_description: "x".repeat(1025) })] })],
    ["invalid calendar date", body({ providers: [provider({ last_hello_at: "2026-02-30T10:00:00Z" })] })],
    ["extra item key", body({ providers: [provider({ healthy: true })] })],
    ["duplicate provider", body({ providers: [provider(), provider()] })]
  ])("rejects malformed success: %s", async (_name, responseBody) => {
    const result = await runAnalysisProviderList(
      request(),
      vi.fn(async () => successResponse(responseBody))
    );
    expect(result).toEqual({
      status: "malformed-success",
      httpStatus: 200,
      problem: {
        status: 200,
        title: "Malformed analysis-provider-list response"
      }
    });
  });

  it("maps network failure without exposing transport evidence", async () => {
    const result = await runAnalysisProviderList(
      request(),
      vi.fn(async () => {
        throw new TypeError("secret-bearing failure");
      })
    );
    expect(result).toEqual({
      status: "network-error",
      message: "Analysis-provider-list request failed."
    });
  });
});
