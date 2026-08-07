import { analysisKindRef, projectRef } from "../helpers/public-api-refs";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { publicApiResponse } from "../helpers/public-api-response";

import { createApiClient } from "../../../src/api/client";
import {
  JOB_CREATE_RESPONSE_SCHEMA_ID,
  JOB_LIST_RESPONSE_SCHEMA_ID
} from "../../../src/api/contract";
import {
  buildJobCreateUrl,
  buildUnsignedJobCreateBody,
  runJobCreate,
  type SignedJobCreateRequest
} from "../../../src/api/job-create";
import {
  jobSpecificationFingerprint
} from "../../../src/api/job-specification";
import { requireJobRef } from "../../../src/api/job-ref";
import { requireJobDescription } from "../../../src/api/job-description";
import { requireOperationRef } from "../../../src/api/operation-ref";
import {
  importClientSigningJson,
  type ImportedSigningCredential
} from "../../../src/auth/client-signing-credential";
import {
  buildRfc9421SigningMaterial,
  signRfc9421SigningMaterial
} from "../../../src/auth/rfc9421-signing";
import { CLIENT_SIGNING_JSON } from "../helpers/client-signing-credential";
import { signedTestPost } from "../helpers/signed-request";
import { testJobSpecification } from "../helpers/job-specification";
import { requireRequestNonce } from "../../../src/auth/nonce";

const apiClient = createApiClient({
  nmrApiOrigin: "https://api.example.test"
});

const REQUEST_FINGERPRINT =
  "sha256:0f0eef9320ba899daf5c1d157f443a468915671d7ec180c40924cdaccc2bb4ac";
const SPECIFICATION_FINGERPRINT =
  "sha256:d773dd039af83cddbc35dd0c73397844143349e0fd8e75b5ffd6e381268d0358";
const JOB_REF = requireJobRef("test Job reference", "job:one");
const ANALYSIS_KIND_REF = analysisKindRef("nmr");
const DESCRIPTION = requireJobDescription(
  "test Job description",
  "Proton reference calculation"
);
const OPERATION_REF = requireOperationRef(
  "test operation reference",
  "operation:one"
);
const PROJECT_REF = projectRef("project:alpha");
const REQUEST_BODY = buildUnsignedJobCreateBody({
  jobRef: JOB_REF,
  operationRef: OPERATION_REF,
  projectRef: PROJECT_REF,
  analysisKindRef: ANALYSIS_KIND_REF,
  description: DESCRIPTION,
  specification: testJobSpecification(
    "basis=sto-3g; charge=0"
  )
});
const NONCE = requireRequestNonce("AAECAwQFBgcICQoLDA0ODw");
const TIMESTAMPS = {
  created: 1_782_360_000,
  expires: 1_782_360_060
};
let SIGNING_CREDENTIAL: ImportedSigningCredential;

beforeAll(async () => {
  SIGNING_CREDENTIAL = await importClientSigningJson(
    CLIENT_SIGNING_JSON
  );
});

type JobCreateRequestOverrides = {
  readonly url?: string;
  readonly body?: string;
  readonly expectedActorRef?: string;
  readonly signal?: AbortSignal;
};

async function signedJobCreateRequest(
  overrides: JobCreateRequestOverrides = {}
): Promise<SignedJobCreateRequest> {
  const url = overrides.url ?? "https://api.example.test/v1/jobs";
  const body = overrides.body ?? REQUEST_BODY;
  const signal = overrides.signal;
  const transportContext = signal === undefined
    ? {}
    : { signal };
  return {
    ...(await signedTestPost(url, body, transportContext)),
    expectedActorRef:
      overrides.expectedActorRef ?? SIGNING_CREDENTIAL.principalRef
  };
}

function validJobCreateResponse(
  overrides: Record<string, unknown> = {}
): string {
  return JSON.stringify({
    actor_ref: "principal:user:test-user",
    created_at: "2026-07-09T12:00:00Z",
    analysis_kind_ref: "nmr",
    job_ref: "job:one",
    operation_ref: "operation:one",
    project_ref: "project:alpha",
    replayed: false,
    request_fingerprint: REQUEST_FINGERPRINT,
    schema_id: JOB_CREATE_RESPONSE_SCHEMA_ID,
    specification_fingerprint: SPECIFICATION_FINGERPRINT,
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

describe("job-create API transport", () => {
  it("pins expected actor evidence before transport handoff", async () => {
    const signedRequest = await signedJobCreateRequest();
    let release!: (response: Response) => void;
    const pending = runJobCreate(
      signedRequest,
      vi.fn(() => new Promise<Response>((resolve) => { release = resolve; }))
    );
    signedRequest.expectedActorRef = "principal:other";
    release(publicApiResponse(validJobCreateResponse(), {
      status: 201,
      headers: { "content-type": "application/json", "cache-control": "no-store" }
    }));

    await expect(pending).resolves.toMatchObject({ status: "committed" });
  });

  it("fingerprints one exact input snapshot across an asynchronous digest", async () => {
    const specification = testJobSpecification("charge=0");
    const expected = await jobSpecificationFingerprint(specification);
    let releaseDigest!: () => void;
    let digestStarted!: () => void;
    const digestGate = new Promise<void>((resolve) => {
      releaseDigest = resolve;
    });
    const digestStartedPromise = new Promise<void>((resolve) => {
      digestStarted = resolve;
    });
    const originalDigest = globalThis.crypto.subtle.digest.bind(
      globalThis.crypto.subtle
    );
    const digestSpy = vi.spyOn(globalThis.crypto.subtle, "digest")
      .mockImplementation(async (algorithm, data) => {
        digestStarted();
        await digestGate;
        return originalDigest(algorithm, data);
      });

    try {
      const pending = jobSpecificationFingerprint(specification);
      await digestStartedPromise;
      releaseDigest();

      await expect(pending).resolves.toBe(expected);
    } finally {
      releaseDigest();
      digestSpy.mockRestore();
    }
  });

  it("preserves Unicode normalization and whitespace in the input identity", async () => {
    const fingerprint = (value: string) => jobSpecificationFingerprint(
      testJobSpecification(value)
    );
    const composed = await fingerprint("é");
    const decomposed = await fingerprint("e\u0301");
    const spaced = await fingerprint(" é ");
    expect(new Set([composed, decomposed, spaced]).size).toBe(3);
  });

  it("builds the contract-owned POST URL", () => {
    expect(buildJobCreateUrl(apiClient)).toBe("https://api.example.test/v1/jobs");
  });

  it.each([
    ["wrong route", { url: "https://api.example.test/v1/projects" }],
    ["query", { url: "https://api.example.test/v1/jobs?unexpected=1" }],
    ["fragment", { url: "https://api.example.test/v1/jobs#unexpected" }],
    ["invalid expected actor", { expectedActorRef: "principal:\u200Bbad" }],
    ["invalid JSON body", { body: "not-json" }],
    [
      "open body shape",
      { body: JSON.stringify({ ...JSON.parse(REQUEST_BODY), unexpected: true }) }
    ],
    [
      "non-string specification",
      { body: JSON.stringify({ ...JSON.parse(REQUEST_BODY), specification: {} }) }
    ]
  ])("rejects signed request drift before mutation transport: %s", async (_name, override) => {
    const fetchImpl = vi.fn();
    await expect((async () =>
      runJobCreate(await signedJobCreateRequest(override), fetchImpl)
    )()).rejects.toThrow();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("sends an already signed JSON POST request with strict fetch options", async () => {
    const request = await signedJobCreateRequest();
    const fetchImpl = vi.fn(
      async () =>
        publicApiResponse(validJobCreateResponse(), {
          status: 201,
          headers: { "content-type": "application/json", "cache-control": "no-store" }
        })
    );

    await expect(
      runJobCreate(request, fetchImpl)
    ).resolves.toMatchObject({
      status: "committed",
      httpStatus: 201
    });

    expect(fetchImpl).toHaveBeenCalledWith("https://api.example.test/v1/jobs", {
      method: "POST",
      headers: {
        Accept: "application/json, application/problem+json",
        ...request.signedRequest.headers
      },
      body: REQUEST_BODY,
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      signal: expect.any(AbortSignal)
    });
  });

  it("accepts a request signed over the exact JSON body bytes", async () => {
    const material = await buildRfc9421SigningMaterial({
      method: "POST",
      url: "https://api.example.test/v1/jobs",
      credentialId: "credential:user:test-user:initial",
      body: REQUEST_BODY,
      contentType: "application/json",
      nonce: NONCE,
      timestamps: TIMESTAMPS
    });
    const signed = await signRfc9421SigningMaterial(SIGNING_CREDENTIAL, material);
    const signal = new AbortController().signal;
    const fetchImpl = vi.fn(
      async () =>
        publicApiResponse(validJobCreateResponse(), {
          status: 201,
          headers: { "content-type": "application/json", "cache-control": "no-store" }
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
          signedRequest: signed,
          expectedApiOrigin: "https://api.example.test",
          expectedActorRef: SIGNING_CREDENTIAL.principalRef,
          signal
        }, fetchImpl
      )
    ).resolves.toMatchObject({
      status: "committed",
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
      signal: expect.any(AbortSignal)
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
          await signedJobCreateRequest({ signal: controller.signal }), fetchImpl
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
        publicApiResponse(validJobCreateResponse({ replayed }), {
          status,
          headers: { "content-type": "application/json", "cache-control": "no-store" }
        })
    );

    const result = await runJobCreate(await signedJobCreateRequest(), fetchImpl);
    expect(result).toEqual({
      status: "committed",
      httpStatus: status,
      response: {
        schemaId: JOB_CREATE_RESPONSE_SCHEMA_ID,
        submitterRef: "principal:user:test-user",
        analysisKindRef: "nmr",
        createdAt: "2026-07-09T12:00:00Z",
        jobRef: JOB_REF,
        operationRef: OPERATION_REF,
        projectRef: PROJECT_REF,
        replayed,
        requestFingerprint: REQUEST_FINGERPRINT,
        specificationFingerprint: SPECIFICATION_FINGERPRINT
      }
    });
    if (result.status !== "committed") throw new Error("Expected Job-create receipt.");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.response)).toBe(true);
  });

  it("keeps a mismatched specification fingerprint unconfirmed", async () => {
    const response = publicApiResponse(validJobCreateResponse({
      specification_fingerprint: `sha256:${"0".repeat(64)}`
    }), {
      status: 201,
      headers: {
        "content-type": "application/json",
        "cache-control": "no-store"
      }
    });

    await expect(
      runJobCreate(await signedJobCreateRequest(), vi.fn(async () => response))
    ).resolves.toMatchObject({
      status: "unconfirmed",
      cause: "malformed-success",
      httpStatus: 201
    });
  });

  it("keeps a duplicate-member success response unconfirmed", async () => {
    const ambiguous = validJobCreateResponse().replace(
      '"replayed":false',
      '"replayed":true,"replayed":false'
    );
    const response = publicApiResponse(ambiguous, {
      status: 201,
      headers: {
        "content-type": "application/json",
        "cache-control": "no-store"
      }
    });

    await expect(
      runJobCreate(await signedJobCreateRequest(), vi.fn(async () => response))
    ).resolves.toMatchObject({
      status: "unconfirmed",
      cause: "malformed-success",
      httpStatus: 201
    });
  });

  it.each([
    { httpStatus: 201 as const, replayed: false },
    { httpStatus: 200 as const, replayed: true }
  ])("hashes identity only after receiving a $httpStatus receipt", async ({
    httpStatus,
    replayed
  }) => {
    const request = await signedJobCreateRequest();
    const fetchImpl = vi.fn(async () =>
      publicApiResponse(validJobCreateResponse({ replayed }), {
        status: httpStatus,
        headers: {
          "content-type": "application/json",
          "cache-control": "no-store"
        }
      })
    );
    const digestSpy = vi
      .spyOn(globalThis.crypto.subtle, "digest")
      .mockRejectedValueOnce(new DOMException("digest unavailable", "OperationError"));
    try {
      await expect(
        runJobCreate(request, fetchImpl)
      ).resolves.toMatchObject({
        status: "unconfirmed",
        cause: "response-processing-failure",
        httpStatus,
        message:
          "The submission was sent, but its receipt could not be verified. The Job may have been created. Retry the same submission."
      });
      expect(fetchImpl).toHaveBeenCalledOnce();
    } finally {
      digestSpy.mockRestore();
    }
  });

  it("does not launder an unexpected fingerprint defect as uncertainty", async () => {
    const request = await signedJobCreateRequest();
    const defect = new Error("fingerprint invariant failed");
    const digestSpy = vi.spyOn(globalThis.crypto.subtle, "digest").mockRejectedValueOnce(defect);
    try {
      await expect(runJobCreate(
        request,
        vi.fn(async () => publicApiResponse(validJobCreateResponse(), {
          status: 201,
          headers: { "content-type": "application/json", "cache-control": "no-store" }
        }))
      )).rejects.toBe(defect);
    } finally {
      digestSpy.mockRestore();
    }
  });

  it("rejects a malformed candidate before local fingerprint verification", async () => {
    const request = await signedJobCreateRequest();
    const digestSpy = vi
      .spyOn(globalThis.crypto.subtle, "digest")
      .mockRejectedValue(new Error("digest unavailable"));
    try {
      await expect(runJobCreate(
        request,
        vi.fn(async () => publicApiResponse(
          validJobCreateResponse({ actor_ref: "principal:other" }),
          {
            status: 201,
            headers: {
              "content-type": "application/json",
              "cache-control": "no-store"
            }
          }
        ))
      )).resolves.toMatchObject({
        status: "unconfirmed",
        cause: "malformed-success",
        httpStatus: 201
      });
      expect(digestSpy).not.toHaveBeenCalled();
    } finally {
      digestSpy.mockRestore();
    }
  });

  it("accepts API-rendered fractional created_at timestamps", async () => {
    const fetchImpl = vi.fn(
      async () =>
        publicApiResponse(
          validJobCreateResponse({ created_at: "2026-07-09T12:00:00.123456Z" }),
          {
            status: 201,
            headers: { "content-type": "application/json", "cache-control": "no-store" }
          }
        )
    );

    await expect(
      runJobCreate(await signedJobCreateRequest(), fetchImpl)
    ).resolves.toMatchObject({
      status: "committed",
      response: {
        createdAt: "2026-07-09T12:00:00.123456Z"
      }
    });
  });

  it.each([
    ["invalid JSON", "not-json"],
    [
      "wrong schema",
      validJobCreateResponse({ schema_id: JOB_LIST_RESPONSE_SCHEMA_ID })
    ],
    ["extra top-level key", validJobCreateResponse({ extra: "unexpected" })],
    ["bad replayed", validJobCreateResponse({ replayed: "false" })],
    [
      "wrong actor",
      validJobCreateResponse({ actor_ref: "principal:user:run-user" })
    ],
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
      validJobCreateResponse({ analysis_kind_ref: "other" })
    ]
  ])("keeps malformed 2xx JSON retryable as an ambiguous outcome: %s", async (_name, body) => {
    const fetchImpl = vi.fn(
      async () =>
        publicApiResponse(body, {
          status: 201,
          headers: { "content-type": "application/json", "cache-control": "no-store" }
        })
    );

    await expect(
      runJobCreate(await signedJobCreateRequest(), fetchImpl)
    ).resolves.toEqual({
      status: "unconfirmed",
      cause: "malformed-success",
      httpStatus: 201,
      message: "The submission was sent, but the response could not be verified. The Job may have been created. Retry the same submission."
    });
  });

  it.each([
    [
      "wrong media type",
      () => publicApiResponse(validJobCreateResponse(), {
        status: 201,
        headers: { "content-type": "text/html" }
      }),
      "The submission was sent and the API returned HTTP 201, but the receipt was not labelled as JSON. The Job may have been created. Retry the same submission."
    ],
    [
      "invalid UTF-8",
      () => publicApiResponse(
        invalidUtf8Json(validJobCreateResponse({ actor_ref: "principal:~" })),
        {
          status: 201,
          headers: { "content-type": "application/json", "cache-control": "no-store" }
        }
      ),
      "The submission was sent and the API returned HTTP 201, but the receipt body was not valid UTF-8. The Job may have been created. Retry the same submission."
    ]
  ])("keeps a malformed success representation retryable: %s", async (_name, response, message) => {
    await expect(
      runJobCreate(await signedJobCreateRequest(), vi.fn(async () => response()))
    ).resolves.toEqual({
      status: "unconfirmed",
      cause: "malformed-success",
      httpStatus: 201,
      message
    });
  });

  it("keeps a success without routed-topology evidence retryable", async () => {
    const response = new Response(validJobCreateResponse(), {
      status: 201,
      headers: {
        "content-type": "application/json",
        "cache-control": "no-store"
      }
    });

    await expect(
      runJobCreate(await signedJobCreateRequest(), vi.fn(async () => response))
    ).resolves.toEqual({
      status: "unconfirmed",
      cause: "malformed-success",
      httpStatus: 201,
      message: "The submission was sent and the API returned HTTP 201, but the receipt did not identify a valid routed API topology. The Job may have been created. Retry the same submission."
    });
  });

  it("keeps a corrupt non-success response definitive", async () => {
    const response = publicApiResponse(
      invalidUtf8Json('{"status":401,"title":"Invalid ~ signature"}'),
      {
        status: 401,
        headers: { "content-type": "application/problem+json", "cache-control": "no-store", "x-request-id": "request:test" }
      }
    );

    await expect(
      runJobCreate(await signedJobCreateRequest(), vi.fn(async () => response))
    ).resolves.toEqual({
      status: "rejected",
      httpStatus: 401,
      problem: { status: 401, title: "HTTP 401", requestId: "request:test" },
      problemSource: "fallback",
      contractIssues: ["body"]
    });
  });

  it("keeps an oversized server-error response unconfirmed", async () => {
    const response = publicApiResponse(new ReadableStream(), {
      status: 503,
      headers: {
        "content-type": "application/problem+json",
        "x-request-id": "request:test",
        "content-length": String(1024 * 1024 + 1)
      }
    });

    await expect(
      runJobCreate(await signedJobCreateRequest(), vi.fn(async () => response))
    ).resolves.toEqual({
      status: "unconfirmed",
      cause: "unconfirmed-response",
      httpStatus: 503,
      problem: { status: 503, title: "HTTP 503", requestId: "request:test" },
      problemSource: "fallback",
      contractIssues: ["cache-control", "body"],
      message: "The submission was sent, but the API did not return a definitive outcome. The Job may have been created. Retry the same submission."
    });
  });

  it.each([404, 422, 500, 503])(
    "keeps unpublished response status %s unconfirmed",
    async (httpStatus) => {
      const response = publicApiResponse(
        JSON.stringify({
          status: httpStatus,
          title: "No definitive outcome",
          type: "urn:nmr-api:problem:unconfirmed-test",
          instance: `urn:nmr-api:request:req-${httpStatus}`,
          request_id: `req-${httpStatus}`
        }),
        {
          status: httpStatus,
          headers: { "content-type": "application/problem+json", "cache-control": "no-store", "x-request-id": `req-${httpStatus}` }
        }
      );

      await expect(
        runJobCreate(await signedJobCreateRequest(), vi.fn(async () => response))
      ).resolves.toEqual({
        status: "unconfirmed",
        cause: "unconfirmed-response",
        httpStatus,
        problem: {
          status: httpStatus,
          title: "No definitive outcome",
          type: "urn:nmr-api:problem:unconfirmed-test",
          requestId: `req-${httpStatus}`
        },
        problemSource: "informative-problem-json",
        contractIssues: ["body"],
        message:
          "The submission was sent, but the API did not return a definitive outcome. The Job may have been created. Retry the same submission."
      });
    }
  );

  it.each([202, 204, 206, 299])(
    "keeps unpublished success status %s unconfirmed",
    async (httpStatus) => {
      const response = publicApiResponse(
        httpStatus === 204 ? null : validJobCreateResponse(),
        {
          status: httpStatus,
          headers: { "content-type": "application/json", "cache-control": "no-store" }
        }
      );

      await expect(
        runJobCreate(await signedJobCreateRequest(), vi.fn(async () => response))
      ).resolves.toEqual({
        status: "unconfirmed",
        cause: "malformed-success",
        httpStatus,
        message:
          "The submission was sent, but the response could not be verified. The Job may have been created. Retry the same submission."
      });
    }
  );

  it.each([
    [200, false],
    [201, true]
  ])("rejects replay/status mismatches for HTTP %s", async (status, replayed) => {
    const fetchImpl = vi.fn(
      async () =>
        publicApiResponse(validJobCreateResponse({ replayed }), {
          status,
          headers: { "content-type": "application/json", "cache-control": "no-store" }
        })
    );

    await expect(
      runJobCreate(await signedJobCreateRequest(), fetchImpl)
    ).resolves.toEqual({
      status: "unconfirmed",
      cause: "malformed-success",
      httpStatus: status,
      message: "The submission was sent, but the response could not be verified. The Job may have been created. Retry the same submission."
    });
  });

  it("preserves authentication failure and authorization denial", async () => {
    const authFailure = vi.fn(
      async () =>
        publicApiResponse(JSON.stringify({
          status: 401,
          title: "Request authentication failed",
          type: "urn:nmr-api:problem:authentication-failed",
          instance: "urn:nmr-api:request:req-401",
          request_id: "req-401"
        }), {
          status: 401,
          headers: { "content-type": "application/problem+json", "cache-control": "no-store", "x-request-id": "req-401" }
        })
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
      runJobCreate(await signedJobCreateRequest(), authFailure)
    ).resolves.toEqual({
      status: "rejected",
      httpStatus: 401,
      problem: { status: 401, title: "Request authentication failed", type: "urn:nmr-api:problem:authentication-failed", requestId: "req-401" },
      problemSource: "problem-json"
    });
    await expect(
      runJobCreate(await signedJobCreateRequest(), authorizationDenied)
    ).resolves.toEqual({
      status: "rejected",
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

  it("keeps server errors and network failures unconfirmed without leaking request details", async () => {
    const serverProblem = vi.fn(
      async () =>
        publicApiResponse("<h1>bad gateway</h1>", {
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
      runJobCreate(await signedJobCreateRequest(), serverProblem)
    ).resolves.toEqual({
      status: "unconfirmed",
      cause: "unconfirmed-response",
      httpStatus: 502,
      problem: { status: 502, title: "HTTP 502" },
      problemSource: "fallback",
      contractIssues: ["cache-control", "content-type", "request-id"],
      message: "The submission was sent, but the API did not return a definitive outcome. The Job may have been created. Retry the same submission."
    });
    await expect(
      runJobCreate(await signedJobCreateRequest(), networkFailure)
    ).resolves.toEqual({
      status: "unconfirmed",
      cause: "network-error",
      message: "The API may have received the submission, but the connection failed before a response was received. The Job may have been created. Retry the same submission."
    });
  });

  it("maps successful response body rejection to the existing network error", async () => {
    const response = publicApiResponse(new ReadableStream({
      start(controller) {
        controller.error(new Error("body read failed"));
      }
    }), {
      status: 201,
      headers: { "content-type": "application/json", "cache-control": "no-store" }
    });
    const fetchImpl = vi.fn(async () => response);

    await expect(
      runJobCreate(await signedJobCreateRequest(), fetchImpl)
    ).resolves.toEqual({
      status: "unconfirmed",
      cause: "network-error",
      message: "The API may have received the submission, but the connection failed before a response was received. The Job may have been created. Retry the same submission."
    });
  });

  it("treats an oversized success response as an ambiguous submission", async () => {
    const response = publicApiResponse(new ReadableStream(), {
      status: 201,
      headers: {
        "content-type": "application/json",
        "cache-control": "no-store",
        "content-length": String(1024 * 1024 + 1)
      }
    });

    await expect(
      runJobCreate(
        await signedJobCreateRequest(), vi.fn(async () => response)
      )
    ).resolves.toEqual({
      status: "unconfirmed",
      cause: "response-too-large",
      httpStatus: 201,
      message: "The submission was sent, but the response exceeded the client limit. The Job may have been created. Retry the same submission."
    });
  });

  it("maps the transport deadline to a safe job-create timeout", async () => {
    vi.useFakeTimers();
    try {
      const pending = runJobCreate(
        await signedJobCreateRequest(), vi.fn(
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
        status: "unconfirmed",
        cause: "timeout",
        message: "The API may have received the submission, but no response was received before the timeout. The Job may have been created. Retry the same submission."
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
        status: 201,
        headers: { "content-type": "application/json", "cache-control": "no-store" }
      })
    );

    await expect(
      runJobCreate(
        await signedJobCreateRequest({ signal: controller.signal }), fetchImpl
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
