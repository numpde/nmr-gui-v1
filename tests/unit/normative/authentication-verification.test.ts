import { describe, expect, it, vi } from "vitest";
import { publicApiResponse } from "../helpers/public-api-response";

import {
  buildAuthenticationVerificationUrl,
  runAuthenticationVerification
} from "../../../src/api/authentication-verification";
import { createApiClient } from "../../../src/api/client";
import { AUTHENTICATION_VERIFICATION_OPERATION } from "../../../src/api/authentication-verification";
import { signedTestGet } from "../helpers/signed-request";

const AUTHENTICATION_VERIFICATION_URL =
  "https://api.example.test/v1/authentication/verify";
const SIGNED_GET = await signedTestGet(AUTHENTICATION_VERIFICATION_URL);

describe("authentication verification", () => {
  it("projects the exact signed no-content operation from OpenAPI", () => {
    expect(AUTHENTICATION_VERIFICATION_OPERATION).toMatchObject({
      method: "GET",
      pathTemplate: "/v1/authentication/verify",
      success: {
        kind: "no-content",
        httpStatus: 204,
        cacheControl: "no-store",
        maxResponseBytes: 4096
      }
    });
    expect(Object.isFrozen(AUTHENTICATION_VERIFICATION_OPERATION)).toBe(true);
    expect(Object.isFrozen(AUTHENTICATION_VERIFICATION_OPERATION.success)).toBe(true);
    expect(Object.isFrozen(
      AUTHENTICATION_VERIFICATION_OPERATION.problemResponse
    )).toBe(true);
  });

  it("builds the verification URL from the reviewed operation", () => {
    const apiClient = createApiClient({
      nmrApiOrigin: "https://api.example.test"
    });

    expect(buildAuthenticationVerificationUrl(apiClient)).toBe(
      "https://api.example.test/v1/authentication/verify"
    );
  });

  it("accepts only an exact empty 204 with the reviewed cache policy", async () => {
    const fetchImpl = vi.fn(async () =>
      publicApiResponse(null, {
        status: 204,
        headers: { "cache-control": "no-store" }
      })
    );

    await expect(
      runAuthenticationVerification(SIGNED_GET, fetchImpl)
    ).resolves.toEqual({ status: "success", httpStatus: 204 });
  });

  it.each([
    "https://api.example.test/v1/authentication/verify?unexpected=1",
    "https://api.example.test/v1/authentication/verify#unexpected",
    "https://api.example.test/v1/authentication/verify/"
  ])("rejects a noncanonical verification URL before fetch: %s", async (url) => {
    const fetchImpl = vi.fn();

    await expect((async () =>
      runAuthenticationVerification(await signedTestGet(url), fetchImpl)
    )()).rejects.toThrow();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("classifies only 401 as authentication failure", async () => {
    const response = problemResponse(401, "Authentication failed");

    await expect(
      runAuthenticationVerification(SIGNED_GET, vi.fn(async () => response))
    ).resolves.toMatchObject({
      status: "authentication-failure",
      httpStatus: 401,
      problem: { status: 401, title: "Authentication failed" }
    });
  });

  it.each([403, 503])("keeps HTTP %s as an ordinary Problem", async (httpStatus) => {
    const response = problemResponse(httpStatus, `Problem ${httpStatus}`);

    await expect(
      runAuthenticationVerification(SIGNED_GET, vi.fn(async () => response))
    ).resolves.toMatchObject({
      status: "problem",
      httpStatus,
      problem: { status: httpStatus, title: `Problem ${httpStatus}` }
    });
  });

  it("reports a malformed successful response without inventing a Problem", async () => {
    const response = publicApiResponse(null, {
      status: 204,
      headers: { "cache-control": "private" }
    });

    await expect(
      runAuthenticationVerification(SIGNED_GET, vi.fn(async () => response))
    ).resolves.toEqual({
      status: "malformed-response",
      httpStatus: 204,
      reason: "cache-control",
      message: "Authentication-verification response did not match the API contract."
    });
  });

  it("normalizes network failures", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });

    await expect(
      runAuthenticationVerification(SIGNED_GET, fetchImpl)
    ).resolves.toEqual({
      status: "network-error",
      message: "Authentication verification request failed."
    });
  });
});

function problemResponse(httpStatus: number, title: string): Response {
  return publicApiResponse(
    JSON.stringify({
      status: httpStatus,
      title,
      type: `urn:nmr-api:problem:${httpStatus}`,
      instance: `urn:nmr-api:request:req-${httpStatus}`,
      request_id: `req-${httpStatus}`
    }),
    {
      status: httpStatus,
      headers: { "content-type": "application/problem+json", "cache-control": "no-store", "x-request-id": `req-${httpStatus}` }
    }
  );
}
