import { describe, expect, it, vi } from "vitest";

import { createApiClient } from "../../../src/api/client";
import {
  createJobCancellationContract,
  isDefinitiveJobCancellationRejectionStatus,
  JOB_CANCELLATION_RESPONSE_SCHEMA_ID
} from "../../../src/api/contract";
import {
  buildJobCancellationUrl,
  runJobCancellation,
  type SignedJobCancellationRequest
} from "../../../src/api/job-cancellation";
import { requireJobRef, type JobRef } from "../../../src/api/job-ref";
import {
  createPublicContractSource,
  PUBLIC_CONTRACT_SOURCE
} from "../../../src/api/public-contract-source";

const JOB_REF = requireJobRef("test Job reference", "job:nmr-dev");
const PATH = `/v1/jobs/${JOB_REF}/cancellation`;
const REQUEST: SignedJobCancellationRequest = {
  method: "PUT",
  url: `https://api.example.test${PATH}`,
  expectedApiOrigin: "https://api.example.test",
  headers: {
    "Signature-Input": "sig-abc=(...)",
    Signature: "sig-abc=:signature:"
  },
  expectedActorRef: "principal:nmr-dev",
  signal: new AbortController().signal
};

describe("Job cancellation API", () => {
  it("derives definitive rejection statuses from the API contract", () => {
    for (const status of [400, 401, 403, 431]) {
      expect(isDefinitiveJobCancellationRejectionStatus(status)).toBe(true);
    }
    for (const status of [404, 409, 422, 500, 503]) {
      expect(isDefinitiveJobCancellationRejectionStatus(status)).toBe(false);
    }
  });

  it("represents a newly published definitive rejection without a client status edit", () => {
    const document = clonedJobCancellationContractDocument();
    const operation = cancellationOperation(document);
    const certainty = operation["x-nmr-outcome-certainty"] as {
      "rejected-statuses": number[];
    };
    const responses = operation.responses as Record<string, unknown>;
    certainty["rejected-statuses"].push(409);
    responses["409"] = { $ref: "#/components/responses/ProblemResponse" };
    expect(
      createJobCancellationContract(
        createPublicContractSource(document)
      ).isDefinitiveRejectionStatus(409)
    ).toBe(true);
  });

  it("accepts additive Problem responses without changing outcome certainty", () => {
    const document = clonedJobCancellationContractDocument();
    const responses = cancellationOperation(document).responses as Record<string, unknown>;
    responses["418"] = {
      $ref: "#/components/responses/ProblemResponse"
    };
    const contract = createJobCancellationContract(
      createPublicContractSource(document)
    );
    expect(contract.operation.method).toBe("PUT");
    expect(contract.isDefinitiveRejectionStatus(418)).toBe(false);
  });

  it("builds only the exact literal JobRef route", () => {
    const client = createApiClient({ nmrApiOrigin: "https://api.example.test" });

    expect(buildJobCancellationUrl(client, JOB_REF)).toBe(REQUEST.url);
    for (const invalid of [
      "plain-ref",
      "project:nmr-dev",
      "job%3Anmr-dev",
      "../job:nmr-dev",
      ".",
      "..",
      "café",
      "job[one",
      `job:${"a".repeat(125)}`
    ]) {
      expect(() => buildJobCancellationUrl(client, invalid as JobRef)).toThrow();
    }
  });

  it.each([
    `${REQUEST.url}?unexpected=1`,
    `${REQUEST.url}#fragment`,
    `${REQUEST.url}/`
  ])("rejects a noncanonical signed target before fetch: %s", async (url) => {
    const fetchImpl = vi.fn();

    await expect(
      runJobCancellation({ ...REQUEST, url }, fetchImpl)
    ).rejects.toThrow(
      "Signed Job-cancellation request must target its exact contract route."
    );
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rejects an invalid expected actor before fetch", async () => {
    const fetchImpl = vi.fn();

    await expect(
      runJobCancellation(
        { ...REQUEST, expectedActorRef: "principal:\u200Bbad" },
        fetchImpl
      )
    ).rejects.toThrow(
      "Signed Job-cancellation request must identify its expected actor."
    );
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rejects a runtime method mismatch before cancellation handoff", async () => {
    const fetchImpl = vi.fn();
    const malformed = {
      ...REQUEST,
      method: "POST"
    } as unknown as SignedJobCancellationRequest;

    await expect(runJobCancellation(malformed, fetchImpl)).rejects.toThrow(
      "method must match"
    );
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each([
    { httpStatus: 201, replayed: false },
    { httpStatus: 200, replayed: true }
  ])(
    "accepts the exact committed $httpStatus response",
    async ({ httpStatus, replayed }) => {
      const fetchImpl = vi.fn(
        async (_input: string | URL | Request, _init?: RequestInit) =>
          cancellationResponse({ httpStatus, replayed })
      );

      const result = await runJobCancellation(REQUEST, fetchImpl);
      expect(result).toEqual({
        status: "committed",
        httpStatus,
        response: cancellationBody({ replayed })
      });
      if (result.status !== "committed") throw new Error("Expected cancellation receipt.");
      expect(Object.isFrozen(result)).toBe(true);
      expect(Object.isFrozen(result.response)).toBe(true);
      expect(fetchImpl.mock.calls[0]?.[1]).not.toHaveProperty("body");
    }
  );

  it("preserves definitive rejection while reporting ProblemResponse drift", async () => {
    const response = problemResponse(403);
    response.headers.delete("cache-control");

    await expect(
      runJobCancellation(REQUEST, vi.fn(async () => response))
    ).resolves.toMatchObject({
      status: "rejected",
      cause: "denied",
      httpStatus: 403,
      contractIssues: ["cache-control"]
    });
  });

  it.each([
    {
      name: "actor binding",
      response: () =>
        cancellationResponse({
          httpStatus: 201,
          replayed: false,
          actorRef: "principal:nmr-run"
        })
    },
    {
      name: "status/replay binding",
      response: () => cancellationResponse({ httpStatus: 201, replayed: true })
    },
    {
      name: "job binding",
      response: () =>
        cancellationResponse({
          httpStatus: 201,
          replayed: false,
          jobRef: "job:other"
        })
    },
    {
      name: "cache policy",
      response: () =>
        cancellationResponse({
          httpStatus: 201,
          replayed: false,
          cacheControl: "private"
        })
    },
    {
      name: "location",
      response: () =>
        cancellationResponse({
          httpStatus: 201,
          replayed: false,
          location: "/v1/jobs/job:other/cancellation"
        })
    },
    {
      name: "request fingerprint binding",
      response: () =>
        cancellationResponse({
          httpStatus: 201,
          replayed: false,
          requestFingerprint: `sha256:${"b".repeat(64)}`
        })
    }
  ])("keeps malformed committed response unconfirmed: $name", async ({ response }) => {
    await expect(
      runJobCancellation(REQUEST, vi.fn(async () => response()))
    ).resolves.toMatchObject({
      status: "unconfirmed",
      cause: "malformed-success"
    });
  });

  it("keeps a duplicate-member committed response unconfirmed", async () => {
    const valid = cancellationResponse({ httpStatus: 201, replayed: false });
    const ambiguous = (await valid.text()).replace(
      '"state":"cancelled"',
      '"state":"submitted","state":"cancelled"'
    );
    const response = new Response(ambiguous, {
      status: 201,
      headers: {
        "content-type": "application/json",
        "cache-control": "no-store",
        location: PATH
      }
    });

    await expect(
      runJobCancellation(REQUEST, vi.fn(async () => response))
    ).resolves.toMatchObject({
      status: "unconfirmed",
      cause: "malformed-success",
      httpStatus: 201
    });
  });

  it("treats fingerprint verification failure as post-response uncertainty", async () => {
    const fetchImpl = vi.fn(async () =>
      cancellationResponse({ httpStatus: 201, replayed: false })
    );
    const digestSpy = vi
      .spyOn(globalThis.crypto.subtle, "digest")
      .mockRejectedValueOnce(new DOMException("digest unavailable", "OperationError"));
    try {
      await expect(runJobCancellation(REQUEST, fetchImpl)).resolves.toMatchObject({
        status: "unconfirmed",
        cause: "response-processing-failure",
        httpStatus: 201,
        message:
          "This client could not verify the Job-cancellation receipt, so cancellation is unconfirmed. Retry the same cancellation."
      });
      expect(fetchImpl).toHaveBeenCalledOnce();
    } finally {
      digestSpy.mockRestore();
    }
  });

  it("does not launder an unexpected fingerprint defect as uncertainty", async () => {
    const defect = new Error("fingerprint invariant failed");
    const digestSpy = vi.spyOn(globalThis.crypto.subtle, "digest").mockRejectedValueOnce(defect);
    try {
      await expect(runJobCancellation(
        REQUEST,
        vi.fn(async () => cancellationResponse({ httpStatus: 201, replayed: false }))
      )).rejects.toBe(defect);
    } finally {
      digestSpy.mockRestore();
    }
  });

  it("rejects a malformed candidate before local fingerprint verification", async () => {
    const digestSpy = vi
      .spyOn(globalThis.crypto.subtle, "digest")
      .mockRejectedValue(new Error("digest unavailable"));
    try {
      await expect(runJobCancellation(
        REQUEST,
        vi.fn(async () => cancellationResponse({
          httpStatus: 201,
          replayed: false,
          actorRef: "principal:other"
        }))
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

  it.each([
    { httpStatus: 400, cause: "invalid-request" },
    { httpStatus: 401, cause: "authentication-failure" },
    { httpStatus: 403, cause: "denied" },
    { httpStatus: 431, cause: "request-headers-too-large" }
  ])(
    "classifies definitive $httpStatus rejection as $cause",
    async ({ httpStatus, cause }) => {
      await expect(
        runJobCancellation(
          REQUEST,
          vi.fn(async () => problemResponse(httpStatus))
        )
      ).resolves.toMatchObject({ status: "rejected", cause, httpStatus });
    }
  );

  it("keeps dependency failure unconfirmed", async () => {
    await expect(
      runJobCancellation(REQUEST, vi.fn(async () => problemResponse(503)))
    ).resolves.toMatchObject({
      status: "unconfirmed",
      cause: "unconfirmed-response",
      httpStatus: 503
    });
  });

  it("keeps network failure unconfirmed", async () => {
    await expect(
      runJobCancellation(
        REQUEST,
        vi.fn(async () => {
          throw new TypeError("Failed to fetch");
        })
      )
    ).resolves.toEqual({
      status: "unconfirmed",
      cause: "network-error",
      message: "The Job-cancellation response was not received."
    });
  });
});

function clonedJobCancellationContractDocument(): Record<string, unknown> {
  const path = "/v1/jobs/{job_ref}/cancellation";
  const schemaNames = [
    "Fingerprint",
    "InputProblemDetailsV1",
    "JobCancellationOperationRef",
    "JobCancellationRequestV1",
    "JobCancellationResponseV1",
    "JobRef",
    "PrincipalRef",
    "ProblemDetailsV1",
    "PublicDateTime"
  ];
  const responseNames = ["InputProblemResponse", "ProblemResponse"];
  return {
    openapi: "3.1.1",
    paths: { [path]: structuredClone(PUBLIC_CONTRACT_SOURCE.getPathItem(path)) },
    security: structuredClone(PUBLIC_CONTRACT_SOURCE.security),
    components: {
      parameters: {},
      securitySchemes: {
        NmrSignature: structuredClone(PUBLIC_CONTRACT_SOURCE.getSecurityScheme("NmrSignature")),
        NmrSignatureInput: structuredClone(PUBLIC_CONTRACT_SOURCE.getSecurityScheme("NmrSignatureInput"))
      },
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

function cancellationOperation(
  document: Record<string, unknown>
): Record<string, unknown> {
  const paths = document.paths as Record<string, unknown>;
  const path = paths["/v1/jobs/{job_ref}/cancellation"] as Record<string, unknown>;
  return path.put as Record<string, unknown>;
}

function cancellationBody({
  replayed,
  actorRef = "principal:nmr-dev",
  jobRef = JOB_REF,
  requestFingerprint =
    "sha256:2ce52f739c3929230e92985dbea707aef6f3e477b595e660fcd43f8a6c5f1e99"
}: {
  replayed: boolean;
  actorRef?: string;
  jobRef?: string;
  requestFingerprint?: string;
}) {
  return {
    schemaId: JOB_CANCELLATION_RESPONSE_SCHEMA_ID,
    actorRef,
    cancelledAt: "2026-07-14T12:00:00Z",
    jobRef,
    operationRef: `job_cancellation:sha256:${"a".repeat(64)}`,
    replayed,
    requestFingerprint,
    state: "cancelled" as const
  };
}

function cancellationResponse({
  httpStatus,
  replayed,
  actorRef,
  jobRef = JOB_REF,
  requestFingerprint,
  cacheControl = "no-store",
  location = PATH
}: {
  httpStatus: number;
  replayed: boolean;
  actorRef?: string;
  jobRef?: string;
  requestFingerprint?: string;
  cacheControl?: string;
  location?: string;
}): Response {
  const body = cancellationBody({
    replayed,
    ...(actorRef === undefined ? {} : { actorRef }),
    jobRef,
    ...(requestFingerprint === undefined ? {} : { requestFingerprint })
  });
  return new Response(
    JSON.stringify({
      schema_id: body.schemaId,
      actor_ref: body.actorRef,
      cancelled_at: body.cancelledAt,
      job_ref: body.jobRef,
      operation_ref: body.operationRef,
      replayed: body.replayed,
      request_fingerprint: body.requestFingerprint,
      state: body.state
    }),
    {
      status: httpStatus,
      headers: {
        "content-type": "application/json",
        "cache-control": cacheControl,
        location
      }
    }
  );
}

function problemResponse(httpStatus: number): Response {
  return new Response(
    JSON.stringify({
      status: httpStatus,
      title: `Problem ${httpStatus}`,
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
