import { beforeAll, describe, expect, it, vi } from "vitest";

import { createApiClient } from "../../../src/api/client";
import { jsonInteger } from "../../../src/api/contract";
import {
  buildJobCreateUrl,
  buildUnsignedJobCreateBody,
  runJobCreate,
  type ExpectedJobCreateIdentifiers,
  type SignedJobCreateRequest
} from "../../../src/api/job-create";
import {
  importClientSigningJson,
  type ImportedSigningCredential
} from "../../../src/auth/client-signing-credential";
import {
  buildRfc9421SigningMaterial,
  signRfc9421SigningMaterial
} from "../../../src/auth/rfc9421-signing";

const apiClient = createApiClient({
  nmrApiOrigin: "https://api.example.test"
});

const REQUEST_FINGERPRINT =
  "sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const SPECIFICATION_FINGERPRINT =
  "sha256:abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789";
const EXPECTED_IDENTIFIERS: ExpectedJobCreateIdentifiers = {
  jobRef: "job:one",
  operationRef: "operation:one",
  projectRef: "project:alpha",
  analysisKindRef: "analysis:nmr"
};
const REQUEST_BODY = buildUnsignedJobCreateBody({
  jobRef: "job:one",
  operationRef: "operation:one",
  projectRef: "project:alpha",
  analysisKindRef: "analysis:nmr",
  specification: { basis: "sto-3g", charge: jsonInteger(0) }
});
const PRIVATE_KEY_PEM = `-----BEGIN PRIVATE KEY-----
MC4CAQAwBQYDK2VwBCIEIAABAgMEBQYHCAkKCwwNDg8QERITFBUWFxgZGhscHR4f
-----END PRIVATE KEY-----
`;
const PUBLIC_KEY_SPKI_BASE64 =
  "MCowBQYDK2VwAyEAA6EHv/POEL4dcN0Y50vAmWfk1jCbpQ1fHdyGZBJVMbg=";
const NONCE = {
  bytes: Uint8Array.from(Array.from({ length: 16 }, (_, index) => index)),
  value: "AAECAwQFBgcICQoLDA0ODw"
};
const TIMESTAMPS = {
  created: 1_782_360_000,
  expires: 1_782_360_060
};
let SIGNING_CREDENTIAL: ImportedSigningCredential;

beforeAll(async () => {
  SIGNING_CREDENTIAL = await importClientSigningJson(
    JSON.stringify({
      schema_id: "nmr.authority_bootstrap.client_signing.v1",
      profile: "dev",
      principal_ref: "principal:nmr-dev",
      credential_ref: "credential:nmr-dev-ed25519",
      algorithm: "ed25519",
      private_key_pkcs8_pem: PRIVATE_KEY_PEM,
      public_key_spki_der_b64: PUBLIC_KEY_SPKI_BASE64
    })
  );
});

function signedJobCreateRequest(): SignedJobCreateRequest {
  return {
    method: "POST",
    url: "https://api.example.test/v1/jobs",
    headers: {
      "Content-Type": "application/json",
      "Content-Digest": "sha-256=:digest:",
      "Signature-Input": "sig-abc=(...)",
      Signature: "sig-abc=:signature:"
    },
    body: REQUEST_BODY,
    signal: new AbortController().signal
  };
}

function validJobCreateResponse(
  overrides: Record<string, unknown> = {}
): string {
  return JSON.stringify({
    actor_ref: "actor:one",
    created_at: "2026-07-09T12:00:00Z",
    analysis_kind_ref: "analysis:nmr",
    job_ref: "job:one",
    operation_ref: "operation:one",
    project_ref: "project:alpha",
    replayed: false,
    request_fingerprint: REQUEST_FINGERPRINT,
    schema_id: "nmr.job.create.response.v1",
    specification_fingerprint: SPECIFICATION_FINGERPRINT,
    ...overrides
  });
}

describe("job-create API transport", () => {
  it("builds the contract-owned POST URL", () => {
    expect(buildJobCreateUrl(apiClient)).toBe("https://api.example.test/v1/jobs");
  });

  it("sends an already signed JSON POST request with strict fetch options", async () => {
    const request = signedJobCreateRequest();
    const fetchImpl = vi.fn(
      async () =>
        new Response(validJobCreateResponse(), {
          status: 201,
          headers: { "content-type": "application/json" }
        })
    );

    await expect(
      runJobCreate(request, EXPECTED_IDENTIFIERS, fetchImpl)
    ).resolves.toMatchObject({
      status: "success",
      httpStatus: 201
    });

    expect(fetchImpl).toHaveBeenCalledWith("https://api.example.test/v1/jobs", {
      method: "POST",
      headers: {
        Accept: "application/json, application/problem+json",
        "Content-Type": "application/json",
        "Content-Digest": "sha-256=:digest:",
        "Signature-Input": "sig-abc=(...)",
        Signature: "sig-abc=:signature:"
      },
      body: REQUEST_BODY,
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      signal: request.signal
    });
  });

  it("accepts a request signed over the exact JSON body bytes", async () => {
    const material = await buildRfc9421SigningMaterial({
      method: "POST",
      url: "https://api.example.test/v1/jobs",
      credentialId: "credential:nmr-dev-ed25519",
      body: REQUEST_BODY,
      contentType: "application/json",
      nonce: NONCE,
      timestamps: TIMESTAMPS
    });
    const signed = await signRfc9421SigningMaterial(SIGNING_CREDENTIAL, material);
    const signal = new AbortController().signal;
    const fetchImpl = vi.fn(
      async () =>
        new Response(validJobCreateResponse(), {
          status: 201,
          headers: { "content-type": "application/json" }
        })
    );

    expect(material.coveredComponents).toEqual([
      "@method",
      "@authority",
      "@path",
      "@query",
      "content-type",
      "content-digest"
    ]);
    await expect(digestHeader(REQUEST_BODY)).resolves.toBe(
      material.headers["Content-Digest"]
    );
    await expect(
      runJobCreate(
        {
          method: "POST",
          url: signed.url,
          headers: signed.headers,
          body: REQUEST_BODY,
          signal
        },
        EXPECTED_IDENTIFIERS,
        fetchImpl
      )
    ).resolves.toMatchObject({
      status: "success",
      httpStatus: 201
    });
    expect(fetchImpl).toHaveBeenCalledWith("https://api.example.test/v1/jobs", {
      method: "POST",
      headers: {
        Accept: "application/json, application/problem+json",
        ...signed.headers
      },
      body: REQUEST_BODY,
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      signal
    });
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
        runJobCreate(
          { ...signedJobCreateRequest(), signal: controller.signal },
          EXPECTED_IDENTIFIERS,
          fetchImpl
        )
      ).rejects.toMatchObject({ name: "AbortError" });
    }
  );

  it.each([
    [201, false],
    [200, true]
  ])("decodes the public JobCreateResponseV1 shape for %s", async (status, replayed) => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(validJobCreateResponse({ replayed }), {
          status,
          headers: { "content-type": "application/json" }
        })
    );

    await expect(
      runJobCreate(signedJobCreateRequest(), EXPECTED_IDENTIFIERS, fetchImpl)
    ).resolves.toEqual({
      status: "success",
      httpStatus: status,
      response: {
        schemaId: "nmr.job.create.response.v1",
        actorRef: "actor:one",
        analysisKindRef: "analysis:nmr",
        createdAt: "2026-07-09T12:00:00Z",
        jobRef: "job:one",
        operationRef: "operation:one",
        projectRef: "project:alpha",
        replayed,
        requestFingerprint: REQUEST_FINGERPRINT,
        specificationFingerprint: SPECIFICATION_FINGERPRINT
      }
    });
  });

  it("accepts API-rendered fractional created_at timestamps", async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(
          validJobCreateResponse({ created_at: "2026-07-09T12:00:00.123456Z" }),
          {
            status: 201,
            headers: { "content-type": "application/json" }
          }
        )
    );

    await expect(
      runJobCreate(signedJobCreateRequest(), EXPECTED_IDENTIFIERS, fetchImpl)
    ).resolves.toMatchObject({
      status: "success",
      response: {
        createdAt: "2026-07-09T12:00:00.123456Z"
      }
    });
  });

  it("accepts API-rendered offset created_at timestamps", async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(
          validJobCreateResponse({ created_at: "2026-07-09T12:00:00+00:00" }),
          {
            status: 201,
            headers: { "content-type": "application/json" }
          }
        )
    );

    await expect(
      runJobCreate(signedJobCreateRequest(), EXPECTED_IDENTIFIERS, fetchImpl)
    ).resolves.toMatchObject({
      status: "success",
      response: {
        createdAt: "2026-07-09T12:00:00+00:00"
      }
    });
  });

  it.each([
    ["invalid JSON", "not-json"],
    [
      "wrong schema",
      validJobCreateResponse({ schema_id: "nmr.job.list.response.v1" })
    ],
    ["extra top-level key", validJobCreateResponse({ extra: "unexpected" })],
    ["bad replayed", validJobCreateResponse({ replayed: "false" })],
    ["bad actor ref", validJobCreateResponse({ actor_ref: "actor:\u200Bone" })],
    [
      "bad request fingerprint",
      validJobCreateResponse({ request_fingerprint: "sha256:request" })
    ],
    [
      "bad specification fingerprint",
      validJobCreateResponse({
        specification_fingerprint: "sha256:specification"
      })
    ],
    ["bad created at", validJobCreateResponse({ created_at: "not-a-date" })],
    [
      "impossible created at date",
      validJobCreateResponse({ created_at: "2026-02-31T12:00:00Z" })
    ],
    ["wrong job ref", validJobCreateResponse({ job_ref: "job:other" })],
    [
      "wrong operation ref",
      validJobCreateResponse({ operation_ref: "operation:other" })
    ],
    ["wrong project ref", validJobCreateResponse({ project_ref: "project:other" })],
    [
      "wrong analysis kind ref",
      validJobCreateResponse({ analysis_kind_ref: "analysis:other" })
    ]
  ])("returns an explicit problem for malformed 2xx JSON: %s", async (_name, body) => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(body, {
          status: 201,
          headers: { "content-type": "application/json" }
        })
    );

    await expect(
      runJobCreate(signedJobCreateRequest(), EXPECTED_IDENTIFIERS, fetchImpl)
    ).resolves.toEqual({
      status: "malformed-success",
      httpStatus: 201,
      problem: {
        status: 201,
        title: "Malformed job-create response"
      }
    });
  });

  it("decodes non-2xx problem envelopes and classifies auth failures and clock skew", async () => {
    const authFailure = vi.fn(
      async () =>
        new Response(JSON.stringify({ status: 401, title: "Invalid signature" }), {
          status: 401,
          headers: { "content-type": "application/problem+json" }
        })
    );
    const clockSkew = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            status: 403,
            title: "Signature expired",
            detail: "created timestamp is outside the accepted clock window"
          }),
          {
            status: 403,
            headers: { "content-type": "application/problem+json" }
          }
        )
    );

    await expect(
      runJobCreate(signedJobCreateRequest(), EXPECTED_IDENTIFIERS, authFailure)
    ).resolves.toEqual({
      status: "auth-failure",
      httpStatus: 401,
      problem: { status: 401, title: "Invalid signature" }
    });
    await expect(
      runJobCreate(signedJobCreateRequest(), EXPECTED_IDENTIFIERS, clockSkew)
    ).resolves.toEqual({
      status: "clock-skew",
      httpStatus: 403,
      problem: {
        status: 403,
        title: "Signature expired",
        detail: "created timestamp is outside the accepted clock window"
      }
    });
  });

  it("classifies generic API problems and network errors without leaking request details", async () => {
    const serverProblem = vi.fn(
      async () =>
        new Response("<h1>bad gateway</h1>", {
          status: 502,
          headers: { "content-type": "text/html" }
        })
    );
    const networkFailure = vi.fn(async () => {
      throw new TypeError(
        "Failed to fetch https://api.example.test/v1/jobs key=credential:test-ed25519 signature sig-abc=:YWJjZGVm:"
      );
    });

    await expect(
      runJobCreate(signedJobCreateRequest(), EXPECTED_IDENTIFIERS, serverProblem)
    ).resolves.toEqual({
      status: "problem",
      httpStatus: 502,
      problem: { status: 502, title: "HTTP 502" }
    });
    await expect(
      runJobCreate(signedJobCreateRequest(), EXPECTED_IDENTIFIERS, networkFailure)
    ).resolves.toEqual({
      status: "network-error",
      message: "Job-create request failed."
    });
  });

  it("maps successful response.text rejection to the existing network error", async () => {
    const response = new Response("", { status: 201 });
    vi.spyOn(response, "text").mockRejectedValue(new Error("body read failed"));
    const fetchImpl = vi.fn(async () => response);

    await expect(
      runJobCreate(signedJobCreateRequest(), EXPECTED_IDENTIFIERS, fetchImpl)
    ).resolves.toEqual({
      status: "network-error",
      message: "Job-create request failed."
    });
  });

  it("rethrows an abort during successful response body read", async () => {
    const controller = new AbortController();
    const abort = new DOMException("The operation was aborted.", "AbortError");
    const response = new Response("", { status: 201 });
    vi.spyOn(response, "text").mockImplementation(async () => {
      controller.abort();
      throw abort;
    });
    const fetchImpl = vi.fn(async () => response);

    await expect(
      runJobCreate(
        { ...signedJobCreateRequest(), signal: controller.signal },
        EXPECTED_IDENTIFIERS,
        fetchImpl
      )
    ).rejects.toBe(abort);
  });
});

async function digestHeader(body: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(body)
  );
  return `sha-256=:${btoa(String.fromCharCode(...new Uint8Array(digest)))}:`;
}
