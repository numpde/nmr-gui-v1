import { publicProblemResponse } from "../helpers/public-problem-response";
import {
  JOB_PROVIDER_SELECTION_UPDATE_OPERATION,
  isDefinitiveJobProviderSelectionUpdateRejectionStatus
} from "../../../src/api/job-provider-selection-update";
import { mutationEvidenceChecks } from "../helpers/mutation-evidence-checks";
import { describe, expect, it, vi } from "vitest";

import { createApiClient } from "../../../src/api/client";
import {
  JOB_PROVIDER_SELECTION_RESPONSE_SCHEMA_ID
} from "../../../src/api/job-provider-selection-response";
import {
  buildJobProviderSelectionUpdateUrl,
  buildUnsignedJobProviderSelectionUpdateBody,
  runJobProviderSelectionUpdate
} from "../../../src/api/job-provider-selection-update";
import { requireJobRef } from "../../../src/api/job-ref";
import type { ProviderRef } from "../../../src/api/provider-ref";
import { publicApiResponse } from "../helpers/public-api-response";
import { signedTestPutWithBody } from "../helpers/signed-request";

const API_CLIENT = createApiClient({ nmrApiOrigin: "https://api.example.test" });
const JOB_REF = requireJobRef("test Job", "job:one");
const URL = "https://api.example.test/v1/jobs/job:one/providers";
const ALPHA = "provider:alpha" as ProviderRef;
const BETA = "provider:beta" as ProviderRef;
const BODY = buildUnsignedJobProviderSelectionUpdateBody({
  providerRefs: [BETA, ALPHA]
});

function responseBody(providerRefs: unknown = [ALPHA, BETA]): string {
  return JSON.stringify({
    schema_id: JOB_PROVIDER_SELECTION_RESPONSE_SCHEMA_ID,
    provider_refs: providerRefs
  });
}

function jsonResponse(body = responseBody(), status = 200): Response {
  return publicApiResponse(body, {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" }
  });
}

async function request(body = BODY) {
  return await signedTestPutWithBody(URL, body);
}

function problemResponse(status: number): Response {
  return publicProblemResponse(JOB_PROVIDER_SELECTION_UPDATE_OPERATION, status, {
    ...(status === 503 ? { type: "urn:nmr-api:problem:service-unavailable" } : {})
  });
}

describe("Job-provider-selection update API boundary", () => {
  it("sends one canonical replacement and commits an equal response set", async () => {
    expect(buildJobProviderSelectionUpdateUrl(API_CLIENT, { jobRef: JOB_REF }))
      .toBe(URL);
    expect(BODY).toBe(
      '{"provider_refs":["provider:alpha","provider:beta"]}'
    );
    const fetchImpl = vi.fn(async () =>
      jsonResponse(responseBody([BETA, ALPHA]))
    );
    const result = await runJobProviderSelectionUpdate(
      await request(),
      fetchImpl
    );
    expect(result).toEqual({
      status: "committed",
      httpStatus: 200,
      response: {
        providerRefs: [ALPHA, BETA]
      }
    });
    if (result.status !== "committed") throw new Error("Expected commit.");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.response)).toBe(true);
    expect(Object.isFrozen(result.response.providerRefs)).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledWith(
      URL,
      expect.objectContaining({ method: "PUT", body: BODY })
    );
  });

  it("commits an empty provider set", async () => {
    const body = buildUnsignedJobProviderSelectionUpdateBody({ providerRefs: [] });
    await expect(runJobProviderSelectionUpdate(
      await request(body),
      vi.fn(async () => jsonResponse(responseBody([])))
    )).resolves.toMatchObject({
      status: "committed",
      response: { providerRefs: [] }
    });
  });

  it.each([
    ["different valid set", responseBody([ALPHA])],
    ["malformed JSON", "not-json"]
  ])("keeps an unverifiable 200 unconfirmed: %s", async (_name, body) => {
    await expect(runJobProviderSelectionUpdate(
      await request(),
      vi.fn(async () => jsonResponse(body))
    )).resolves.toMatchObject({
      status: "unconfirmed",
      cause: "malformed-success",
      message: expect.stringContaining("Load the current provider selection")
    });
  });

  it("distinguishes definitive rejection from an unconfirmed Problem", async () => {
    await expect(runJobProviderSelectionUpdate(
      await request(),
      vi.fn(async () => problemResponse(403))
    )).resolves.toMatchObject({ status: "rejected", httpStatus: 403 });

    await expect(runJobProviderSelectionUpdate(
      await request(),
      vi.fn(async () => problemResponse(503))
    )).resolves.toMatchObject({
      status: "unconfirmed",
      cause: "problem",
      httpStatus: 503,
      message: expect.stringContaining("Load the current provider selection")
    });
  });

  it("keeps network failure unconfirmed without retrying", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError("secret-bearing failure");
    });
    await expect(runJobProviderSelectionUpdate(
      await request(),
      fetchImpl
    )).resolves.toMatchObject({
      status: "unconfirmed",
      cause: "network-error",
      message: expect.stringContaining("Load the current provider selection")
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("keeps oversized and malformed transport responses unconfirmed", async () => {
    await expect(runJobProviderSelectionUpdate(
      await request(),
      vi.fn(async () => jsonResponse("x".repeat(65_537)))
    )).resolves.toMatchObject({
      status: "unconfirmed",
      cause: "response-too-large"
    });
    await expect(runJobProviderSelectionUpdate(
      await request(),
      vi.fn(async () => publicApiResponse("{}", {
        status: 200,
        headers: { "content-type": "text/plain", "cache-control": "no-store" }
      }))
    )).resolves.toMatchObject({
      status: "unconfirmed",
      cause: "malformed-success"
    });
  });

  it("rejects a noncanonical signed body before fetch", async () => {
    const fetchImpl = vi.fn();
    await expect(runJobProviderSelectionUpdate(
      await request('{"provider_refs":["provider:beta","provider:alpha"]}'),
      fetchImpl
    )).rejects.toThrow("must use sorted provider refs");
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

mutationEvidenceChecks(JOB_PROVIDER_SELECTION_UPDATE_OPERATION, request, runJobProviderSelectionUpdate, isDefinitiveJobProviderSelectionUpdateRejectionStatus);
