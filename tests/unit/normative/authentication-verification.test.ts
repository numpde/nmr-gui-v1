import { describe, expect, it, vi } from "vitest";

import {
  buildAuthenticationVerificationUrl,
  runAuthenticationVerification,
  type SignedAuthenticationVerificationRequest
} from "../../../src/api/authentication-verification";
import { createApiClient } from "../../../src/api/client";
import {
  createAuthenticationVerificationOperation,
  getAuthenticationVerificationOperation
} from "../../../src/api/contract";
import {
  createPublicContractSource,
  PUBLIC_CONTRACT_SOURCE
} from "../../../src/api/public-contract-source";

const SIGNED_GET: SignedAuthenticationVerificationRequest = {
  method: "GET",
  url: "https://api.example.test/v1/authentication/verify",
  expectedApiOrigin: "https://api.example.test",
  headers: {
    "Signature-Input": "sig-abc=(...)",
    Signature: "sig-abc=:signature:"
  },
  signal: new AbortController().signal
};

describe("authentication verification", () => {
  it("projects the exact signed no-content operation from OpenAPI", () => {
    expect(getAuthenticationVerificationOperation()).toEqual({
      method: "GET",
      pathTemplate: "/v1/authentication/verify",
      success: {
        kind: "no-content",
        httpStatus: 204,
        cacheControl: "no-store",
        maxResponseBytes: 4096
      }
    });
    expect(Object.isFrozen(getAuthenticationVerificationOperation())).toBe(true);
    expect(Object.isFrozen(getAuthenticationVerificationOperation().success)).toBe(true);
  });

  it("accepts additive Problem responses but not a new success meaning", () => {
    const document = clonedAuthenticationContractDocument();
    const responses = authenticationResponses(document);
    responses["418"] = {
      $ref: "#/components/responses/ProblemResponse"
    };
    expect(createAuthenticationVerificationOperation(
      createPublicContractSource(document)
    ).success.httpStatus)
      .toBe(204);
    responses["302"] = {
      $ref: "#/components/responses/ProblemResponse"
    };
    expect(() => createAuthenticationVerificationOperation(
      createPublicContractSource(document)
    )).toThrow("exact signed no-content boundary");
    delete responses["302"];
    responses["200"] = { description: "Unexpected success" };
    expect(() => createAuthenticationVerificationOperation(
      createPublicContractSource(document)
    )).toThrow(
      "exact signed no-content boundary"
    );
  });

  it("rejects drift in the complete HTTP signature security profile", () => {
    const missingScheme = clonedAuthenticationContractDocument();
    const missingComponents = missingScheme.components as {
      securitySchemes: Record<string, unknown>;
    };
    delete missingComponents.securitySchemes.NmrSignatureInput;
    expect(() => createAuthenticationVerificationOperation(
      createPublicContractSource(missingScheme)
    )).toThrow("exact signed no-content boundary");

    const wrongHeader = clonedAuthenticationContractDocument();
    const wrongComponents = wrongHeader.components as {
      securitySchemes: Record<string, Record<string, unknown>>;
    };
    const signatureScheme = wrongComponents.securitySchemes.NmrSignature;
    if (signatureScheme === undefined) {
      throw new Error("Missing NmrSignature test fixture.");
    }
    signatureScheme.name = "Authorization";
    expect(() => createAuthenticationVerificationOperation(
      createPublicContractSource(wrongHeader)
    )).toThrow("exact signed no-content boundary");

    for (const alternative of [{}, { BearerAuth: [] }]) {
      const bypassAlternative = clonedAuthenticationContractDocument();
      bypassAlternative.security = [
        { NmrSignature: [], NmrSignatureInput: [] },
        alternative
      ];
      expect(() => createAuthenticationVerificationOperation(
        createPublicContractSource(bypassAlternative)
      )).toThrow("exact signed no-content boundary");
    }

    const extraScheme = clonedAuthenticationContractDocument();
    extraScheme.security = [{
      NmrSignature: [],
      NmrSignatureInput: [],
      BearerAuth: []
    }];
    expect(() => createAuthenticationVerificationOperation(
      createPublicContractSource(extraScheme)
    )).toThrow("exact signed no-content boundary");

    const scopedRequirement = clonedAuthenticationContractDocument();
    scopedRequirement.security = [{
      NmrSignature: ["write"],
      NmrSignatureInput: []
    }];
    expect(() => createAuthenticationVerificationOperation(
      createPublicContractSource(scopedRequirement)
    )).toThrow("exact signed no-content boundary");
  });

  it("rejects invalid or misclassified Problem response entries", () => {
    const document = clonedAuthenticationContractDocument();
    const responses = authenticationResponses(document);
    const original400 = responses["400"];
    responses["400"] = {
      $ref: "#/components/responses/ProblemResponse"
    };
    expect(() => createAuthenticationVerificationOperation(
      createPublicContractSource(document)
    )).toThrow(
      "exact signed no-content boundary"
    );
    responses["400"] = original400;
    responses["not-a-status"] = {
      $ref: "#/components/responses/ProblemResponse"
    };
    expect(() => createAuthenticationVerificationOperation(
      createPublicContractSource(document)
    )).toThrow(
      "exact signed no-content boundary"
    );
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
      new Response(null, {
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

    await expect(
      runAuthenticationVerification({ ...SIGNED_GET, url }, fetchImpl)
    ).rejects.toThrow(
      "Signed authentication verification must target its exact contract route."
    );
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
    const response = new Response(null, {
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

function clonedAuthenticationContractDocument(): Record<string, unknown> {
  const path = "/v1/authentication/verify";
  const schemaNames = ["InputProblemDetailsV1", "ProblemDetailsV1"];
  const responseNames = ["InputProblemResponse", "ProblemResponse"];
  return {
    openapi: "3.1.1",
    paths: {
      [path]: structuredClone(PUBLIC_CONTRACT_SOURCE.getPathItem(path))
    },
    security: structuredClone(PUBLIC_CONTRACT_SOURCE.security),
    components: {
      parameters: {},
      securitySchemes: nmrSignatureSecuritySchemes(),
      schemas: Object.fromEntries(
        schemaNames.map((name) => [
          name,
          structuredClone(PUBLIC_CONTRACT_SOURCE.getSchema(name))
        ])
      ),
      responses: Object.fromEntries(
        responseNames.map((name) => [
          name,
          structuredClone(PUBLIC_CONTRACT_SOURCE.getResponse(name))
        ])
      )
    }
  };
}

function nmrSignatureSecuritySchemes(): Record<string, unknown> {
  return {
    NmrSignature: structuredClone(PUBLIC_CONTRACT_SOURCE.getSecurityScheme("NmrSignature")),
    NmrSignatureInput: structuredClone(PUBLIC_CONTRACT_SOURCE.getSecurityScheme("NmrSignatureInput"))
  };
}

function authenticationResponses(
  document: Record<string, unknown>
): Record<string, unknown> {
  const paths = document.paths as Record<string, unknown>;
  const path = paths["/v1/authentication/verify"] as Record<string, unknown>;
  const operation = path.get as Record<string, unknown>;
  return operation.responses as Record<string, unknown>;
}

function problemResponse(httpStatus: number, title: string): Response {
  return new Response(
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
