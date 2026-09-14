import { describe, expect, it, vi } from "vitest";

import { createApiClient } from "../../../src/api/client";
import {
  getJobCancellationOperation,
  isDefinitiveJobCancellationRejectionStatus,
  JOB_CANCELLATION_RESPONSE_SCHEMA_ID
} from "../../../src/api/contract";
import {
  buildJobCancellationUrl,
  runJobCancellation
} from "../../../src/api/job-cancellation";
import { requireJobRef, type JobRef } from "../../../src/api/job-ref";
import { requireJobDescription } from "../../../src/api/job-description";
import { publicApiResponse } from "../helpers/public-api-response";
import { signedTestPost, signedTestPut } from "../helpers/signed-request";
import { jobSnapshot } from "../helpers/job-snapshot";
import { principalRef } from "../helpers/public-api-refs";
import { requirePublicApiOperation } from "../../../src/api/public-contract-source";

const cancellationContract = requirePublicApiOperation("/v1/jobs/{job_ref}/cancellation", "put") as {
  "x-nmr-outcome-certainty": { "rejected-statuses": number[] };
  responses: Record<string, { content: Record<string, { schema: {
    properties: Record<string, { const?: string; enum?: string[] }>;
  } }> }>;
};

const JOB_REF = requireJobRef("test Job reference", "job:nmr-dev");
const PATH = `/v1/jobs/${JOB_REF}/cancellation`;
const REQUEST_URL = `https://api.example.test${PATH}`;
const EXPECTED_JOB = jobSnapshot({
  jobRef: JOB_REF,
  submitterRef: principalRef("principal:user:submitter")
});
const REQUEST = {
  ...(await signedTestPut(REQUEST_URL)),
  expectedJob: EXPECTED_JOB
};

describe("Job cancellation API", () => {
  it("exposes one frozen execution operation", () => {
    const operation = getJobCancellationOperation();
    expect(Object.isFrozen(operation)).toBe(true);
    expect(getJobCancellationOperation()).toBe(operation);
  });

  it("derives definitive rejection statuses from the API contract", () => {
    for (const status of [400, 401, 403, 414, 431]) {
      expect(isDefinitiveJobCancellationRejectionStatus(status)).toBe(true);
    }
    for (const status of [200, 201, 409, 503]) {
      expect(isDefinitiveJobCancellationRejectionStatus(status)).toBe(false);
    }
  });

  it("builds only the exact literal JobRef route", () => {
    const client = createApiClient({ nmrApiOrigin: "https://api.example.test" });

    expect(buildJobCancellationUrl(client, JOB_REF)).toBe(REQUEST_URL);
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
    `${REQUEST_URL}?unexpected=1`,
    `${REQUEST_URL}#fragment`,
    `${REQUEST_URL}/`
  ])("rejects a noncanonical signed target before fetch: %s", async (url) => {
    const fetchImpl = vi.fn();

    await expect((async () =>
      runJobCancellation({
        ...(await signedTestPut(url)),
        expectedJob: EXPECTED_JOB
      }, fetchImpl)
    )()).rejects.toThrow();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("requires the preserved Job snapshot to match the signed route", async () => {
    const fetchImpl = vi.fn();

    await expect(runJobCancellation({
      ...REQUEST,
      expectedJob: jobSnapshot({ jobRef: requireJobRef("other Job", "job:other") })
    }, fetchImpl)).rejects.toThrow(
      "Signed Job-cancellation request must carry the selected Job snapshot."
    );
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rejects a runtime method mismatch before cancellation handoff", async () => {
    const fetchImpl = vi.fn();
    const malformed = {
      ...(await signedTestPost(REQUEST_URL, "{}")),
      expectedJob: EXPECTED_JOB
    } as unknown as Parameters<typeof runJobCancellation>[0];

    await expect(runJobCancellation(malformed, fetchImpl)).rejects.toThrow(
      "method must match"
    );
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("accepts only the exact 200 response with an authoritative cancelled Job", async () => {
    const fetchImpl = vi.fn(
      async (_input: string | URL | Request, _init?: RequestInit) =>
        cancellationResponse({ httpStatus: 200 })
    );

    const result = await runJobCancellation(REQUEST, fetchImpl);
    expect(result).toEqual({
      status: "committed",
      httpStatus: 200,
      response: {
        schemaId: JOB_CANCELLATION_RESPONSE_SCHEMA_ID,
        job: cancelledJob()
      }
    });
    if (result.status !== "committed") throw new Error("Expected cancelled Job.");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.response)).toBe(true);
    expect(Object.isFrozen(result.response.job)).toBe(true);
    expect(fetchImpl.mock.calls[0]?.[1]).not.toHaveProperty("body");
  });

  it("accepts mutable Job facts from the authoritative cancellation response", async () => {
    const description = requireJobDescription(
      "updated description",
      "Changed while cancellation was in flight"
    );
    await expect(runJobCancellation(
      REQUEST,
      vi.fn(async () => cancellationResponse({
        httpStatus: 200,
        job: cancelledJob({ description })
      }))
    )).resolves.toMatchObject({
      status: "committed",
      response: { job: { description, state: "cancelled" } }
    });
  });

  it.each([201, 206])(
    "keeps non-contract success status %s unconfirmed",
    async (httpStatus) => {
      await expect(runJobCancellation(
        REQUEST,
        vi.fn(async () => cancellationResponse({ httpStatus }))
      )).resolves.toMatchObject({
        status: "unconfirmed",
        cause: "malformed-success",
        httpStatus
      });
    }
  );

  it.each(cancellationContract["x-nmr-outcome-certainty"]["rejected-statuses"].flatMap(httpStatus =>
    ["verified", "missing-header", "invalid-body"].map(evidence => ({ httpStatus, evidence }))
  ))("requires evidence of cancellation refusal: $httpStatus $evidence", async ({ httpStatus, evidence }) => {
    let response = problemResponse(httpStatus);
    if (evidence === "missing-header") response.headers.delete("cache-control");
    if (evidence === "invalid-body") response = new Response("<html>Proxy error</html>", { status: httpStatus });

    const fetchImpl = vi.fn(async () => response);
    const result = await runJobCancellation(REQUEST, fetchImpl);
    expect(result).toMatchObject({
      status: evidence === "verified" ? "rejected" : "unconfirmed",
      httpStatus
    });
    expect(fetchImpl).toHaveBeenCalledOnce();
    if (result.status === "unconfirmed") {
      expect(result.message).toContain("may already be cancelled");
      expect(result.message).not.toContain("Proxy error");
    }
  });

  it.each([
    {
      name: "Job identity",
      response: () => cancellationResponse({
        httpStatus: 200,
        job: cancelledJob({ jobRef: requireJobRef("other Job", "job:other") })
      })
    },
    {
      name: "immutable submitter",
      response: () => cancellationResponse({
        httpStatus: 200,
        job: cancelledJob({ submitterRef: principalRef("principal:user:other") })
      })
    },
    {
      name: "non-cancelled state",
      response: () => cancellationResponse({
        httpStatus: 200,
        job: jobSnapshot({ ...EXPECTED_JOB, state: "open" })
      })
    },
    {
      name: "cache policy",
      response: () => cancellationResponse({
        httpStatus: 200,
        cacheControl: "private"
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

  it("keeps extra flat receipt fields unconfirmed", async () => {
    const body = wireCancellationBody(cancelledJob());
    const response = publicApiResponse(JSON.stringify({
      ...body,
      replayed: false,
      cancelled_at: "2026-07-14T12:00:00Z"
    }), {
      status: 200,
      headers: {
        "content-type": "application/json",
        "cache-control": "no-store"
      }
    });

    await expect(
      runJobCancellation(REQUEST, vi.fn(async () => response))
    ).resolves.toMatchObject({
      status: "unconfirmed",
      cause: "malformed-success",
      httpStatus: 200
    });
  });

  it("keeps a duplicate-member committed response unconfirmed", async () => {
    const valid = cancellationResponse({ httpStatus: 200 });
    const ambiguous = (await valid.text()).replace(
      '"state":"cancelled"',
      '"state":"open","state":"cancelled"'
    );
    const response = publicApiResponse(ambiguous, {
      status: 200,
      headers: {
        "content-type": "application/json",
        "cache-control": "no-store"
      }
    });

    await expect(
      runJobCancellation(REQUEST, vi.fn(async () => response))
    ).resolves.toMatchObject({
      status: "unconfirmed",
      cause: "malformed-success",
      httpStatus: 200
    });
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
      message: "The API may have received the cancellation, but the connection failed before a response was received. The Job may already be cancelled."
    });
  });
});

function cancelledJob(
  overrides: Partial<typeof EXPECTED_JOB> = {}
) {
  return jobSnapshot({ ...EXPECTED_JOB, state: "cancelled", ...overrides });
}

function wireJob(job: typeof EXPECTED_JOB) {
  return {
    submitter_ref: job.submitterRef,
    analysis_kind_ref: job.analysisKindRef,
    created_at: job.createdAt,
    description: job.description,
    job_ref: job.jobRef,
    operation_ref: job.operationRef,
    project_ref: job.projectRef,
    request_fingerprint: job.requestFingerprint,
    specification_fingerprint: job.specificationFingerprint,
    state: job.state
  };
}

function wireCancellationBody(job: typeof EXPECTED_JOB) {
  return {
    schema_id: JOB_CANCELLATION_RESPONSE_SCHEMA_ID,
    job: wireJob(job)
  };
}

function cancellationResponse({
  httpStatus,
  job = cancelledJob(),
  cacheControl = "no-store"
}: {
  httpStatus: number;
  job?: typeof EXPECTED_JOB;
  cacheControl?: string;
}): Response {
  return publicApiResponse(JSON.stringify(wireCancellationBody(job)), {
    status: httpStatus,
    headers: {
      "content-type": "application/json",
      "cache-control": cacheControl
    }
  });
}

function problemResponse(
  httpStatus: number,
  overrides: Readonly<{ title?: string; type?: string }> = {}
): Response {
  const properties = cancellationContract.responses[String(httpStatus)]!.content["application/problem+json"]!.schema.properties;
  return publicApiResponse(
    JSON.stringify({
      status: httpStatus,
      title: overrides.title ?? properties.title!.const,
      type: overrides.type ?? properties.type!.const,
      ...(properties.code === undefined ? {} : { code: properties.code.enum![0], detail: "This attempt was refused." }),
      instance: `urn:nmr-api:request:req-${httpStatus}`,
      request_id: `req-${httpStatus}`
    }),
    {
      status: httpStatus,
      headers: {
        "content-type": "application/problem+json",
        "cache-control": "no-store",
        "x-request-id": `req-${httpStatus}`
      }
    }
  );
}
