import { describe, expect, it, vi } from "vitest";

import { createApiClient } from "../../../src/api/client";
import {
  JOB_PROVIDER_SELECTION_MAX_ITEMS,
  JOB_PROVIDER_SELECTION_RESPONSE_SCHEMA_ID
} from "../../../src/api/contract";
import {
  buildJobProviderSelectionReadUrl,
  runJobProviderSelectionRead
} from "../../../src/api/job-provider-selection-read";
import { requireJobRef } from "../../../src/api/job-ref";
import { publicApiResponse } from "../helpers/public-api-response";
import { signedTestGet } from "../helpers/signed-request";

const apiClient = createApiClient({ nmrApiOrigin: "https://api.example.test" });
const JOB_REF = requireJobRef("test Job", "job:one");
const URL = "https://api.example.test/v1/jobs/job:one/providers";
const request = await signedTestGet(URL);

function body(providerRefs: unknown = ["provider:alpha"], extra = {}) {
  return JSON.stringify({
    schema_id: JOB_PROVIDER_SELECTION_RESPONSE_SCHEMA_ID,
    provider_refs: providerRefs,
    ...extra
  });
}

function response(responseBody = body()) {
  return publicApiResponse(responseBody, {
    status: 200,
    headers: { "content-type": "application/json", "cache-control": "no-store" }
  });
}

describe("Job-provider-selection read API boundary", () => {
  it("builds the literal URL and decodes the selected providers", async () => {
    expect(buildJobProviderSelectionReadUrl(apiClient, { jobRef: JOB_REF }))
      .toBe(URL);
    const result = await runJobProviderSelectionRead(
      request,
      vi.fn(async () => response())
    );
    expect(result).toEqual({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: JOB_PROVIDER_SELECTION_RESPONSE_SCHEMA_ID,
        jobRef: JOB_REF,
        providerRefs: ["provider:alpha"]
      }
    });
    if (result.status !== "success") throw new Error("Expected selection read.");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.response)).toBe(true);
    expect(Object.isFrozen(result.response.providerRefs)).toBe(true);
  });

  it("accepts an empty durable selection", async () => {
    await expect(
      runJobProviderSelectionRead(request, vi.fn(async () => response(body([]))))
    ).resolves.toMatchObject({
      status: "success",
      response: { providerRefs: [] }
    });
  });

  it("accepts the contract maximum selection size", async () => {
    const providerRefs = Array.from(
      { length: JOB_PROVIDER_SELECTION_MAX_ITEMS },
      (_, index) => `provider:p${index}`
    );
    await expect(
      runJobProviderSelectionRead(
        request,
        vi.fn(async () => response(body(providerRefs)))
      )
    ).resolves.toMatchObject({ status: "success" });
  });

  it.each([
    ["invalid JSON", "not-json"],
    ["wrong schema", body([], { schema_id: "wrong" })],
    ["extra key", body([], { extra: true })],
    ["not an array", body("provider:alpha")],
    ["invalid ref", body(["alpha"])],
    ["duplicate ref", body(["provider:alpha", "provider:alpha"])],
    [
      "too many refs",
      body(Array.from(
        { length: JOB_PROVIDER_SELECTION_MAX_ITEMS + 1 },
        (_, index) => `provider:p${index}`
      ))
    ],
    [
      "duplicate JSON member",
      `{"schema_id":"${JOB_PROVIDER_SELECTION_RESPONSE_SCHEMA_ID}","provider_refs":[],"provider_refs":[]}`
    ]
  ])("rejects malformed success: %s", async (_name, responseBody) => {
    const result = await runJobProviderSelectionRead(
      request,
      vi.fn(async () => response(responseBody))
    );
    expect(result).toMatchObject({
      status: "malformed-success",
      httpStatus: 200,
      problem: { title: "Malformed Job-provider-selection read response" }
    });
  });

  it.each([
    "/v1/jobs/job:one/providers/",
    "/v1/jobs/job:one/providers?extra=true"
  ])("fails before fetch for an invalid signed path: %s", async (path) => {
    const fetchImpl = vi.fn();
    await expect(
      runJobProviderSelectionRead(
        await signedTestGet(`https://api.example.test${path}`),
        fetchImpl
      )
    ).rejects.toThrow();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("maps network failure without exposing transport evidence", async () => {
    await expect(
      runJobProviderSelectionRead(
        request,
        vi.fn(async () => {
          throw new TypeError("secret-bearing failure");
        })
      )
    ).resolves.toEqual({
      status: "network-error",
      message: "Job-provider-selection read request failed."
    });
  });
});
