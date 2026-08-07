import { describe, expect, it, vi } from "vitest";

import { createApiClient } from "../../../src/api/client";
import { JOB_READ_RESPONSE_SCHEMA_ID } from "../../../src/api/contract";
import {
  buildJobReadUrl,
  runJobRead,
  type SignedJobReadRequest
} from "../../../src/api/job-read";
import { requireJobRef } from "../../../src/api/job-ref";
import { publicApiResponse } from "../helpers/public-api-response";
import { signedTestGet } from "../helpers/signed-request";

const API_CLIENT = createApiClient({ nmrApiOrigin: "https://api.example.test" });
const JOB_REF = requireJobRef("test Job reference", "job:one");
const DEFAULT_REQUEST_URL = buildJobReadUrl(API_CLIENT, { jobRef: JOB_REF });
const defaultRequest = await signedTestGet(DEFAULT_REQUEST_URL);
const SPECIFICATION = "submitted input";
const JOB = {
  actor_ref: "principal:one",
  analysis_kind_ref: "nmr",
  created_at: "2026-07-15T00:00:00Z",
  description: "Proton reference calculation",
  job_ref: JOB_REF,
  operation_ref: "operation:one",
  project_ref: "project:one",
  request_fingerprint: `sha256:${"a".repeat(64)}`,
  specification_fingerprint:
    "sha256:19247567662bdea803c337f6ac55c5ffd8c78de75e4181470532edea823a56dd",
  state: "submitted"
};

function request(): SignedJobReadRequest {
  return defaultRequest;
}

function jsonResponse(body: unknown, status = 200): Response {
  return publicApiResponse(JSON.stringify(body), {
    status,
    headers: {
      "cache-control": "no-store",
      "content-type": "application/json"
    }
  });
}

describe("Job-read API", () => {
  it("returns one exact checked Job snapshot", async () => {
    const result = await runJobRead(
      request(),
      vi.fn(async () =>
        jsonResponse({
          schema_id: JOB_READ_RESPONSE_SCHEMA_ID,
          job: JOB,
          specification: SPECIFICATION
        })
      )
    );

    expect(result).toEqual({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: JOB_READ_RESPONSE_SCHEMA_ID,
        job: {
          submitterRef: "principal:one",
          analysisKindRef: "nmr",
          createdAt: "2026-07-15T00:00:00Z",
          description: "Proton reference calculation",
          jobRef: JOB_REF,
          operationRef: "operation:one",
          projectRef: "project:one",
          requestFingerprint: `sha256:${"a".repeat(64)}`,
          specificationFingerprint:
            "sha256:19247567662bdea803c337f6ac55c5ffd8c78de75e4181470532edea823a56dd",
          state: "submitted"
        },
        specification: SPECIFICATION
      }
    });
    if (result.status !== "success") throw new Error("Expected Job read.");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.response)).toBe(true);
  });

  it.each([
    { schema_id: "wrong", job: JOB, specification: SPECIFICATION },
    {
      schema_id: JOB_READ_RESPONSE_SCHEMA_ID,
      job: { ...JOB, description: "" },
      specification: SPECIFICATION
    },
    {
      schema_id: JOB_READ_RESPONSE_SCHEMA_ID,
      job: { ...JOB, job_ref: "job:other" },
      specification: SPECIFICATION
    },
    {
      schema_id: JOB_READ_RESPONSE_SCHEMA_ID,
      job: { ...JOB, extra: true },
      specification: SPECIFICATION
    },
    { schema_id: JOB_READ_RESPONSE_SCHEMA_ID, job: JOB, extra: true },
    { schema_id: JOB_READ_RESPONSE_SCHEMA_ID, job: JOB },
    { schema_id: JOB_READ_RESPONSE_SCHEMA_ID, job: JOB, specification: {} },
    {
      schema_id: JOB_READ_RESPONSE_SCHEMA_ID,
      job: JOB,
      specification: `${SPECIFICATION} changed`
    }
  ])("rejects response drift", async (body) => {
    await expect(
      runJobRead(request(), vi.fn(async () => jsonResponse(body)))
    ).resolves.toMatchObject({ status: "malformed-success", httpStatus: 200 });
  });

  it("rejects duplicate response members", async () => {
    const response = publicApiResponse(
      `{"schema_id":${JSON.stringify(JOB_READ_RESPONSE_SCHEMA_ID)},"job":${JSON.stringify(JOB)},"job":${JSON.stringify(JOB)},"specification":"submitted input"}`,
      {
        status: 200,
        headers: {
          "cache-control": "no-store",
          "content-type": "application/json"
        }
      }
    );
    await expect(
      runJobRead(request(), vi.fn(async () => response))
    ).resolves.toMatchObject({ status: "malformed-success", httpStatus: 200 });
  });

  it("rejects a non-200 success status before fingerprint processing", async () => {
    const digestSpy = vi.spyOn(globalThis.crypto.subtle, "digest");
    try {
      await expect(runJobRead(
        request(),
        vi.fn(async () => jsonResponse({
          schema_id: JOB_READ_RESPONSE_SCHEMA_ID,
          job: JOB,
          specification: SPECIFICATION
        }, 206))
      )).resolves.toMatchObject({
        status: "malformed-success",
        httpStatus: 206
      });
      expect(digestSpy).not.toHaveBeenCalled();
    } finally {
      digestSpy.mockRestore();
    }
  });

  it("reports local fingerprint verification failure without blaming the API", async () => {
    const digestSpy = vi
      .spyOn(globalThis.crypto.subtle, "digest")
      .mockRejectedValueOnce(
        new DOMException("digest unavailable", "OperationError")
      );
    try {
      await expect(runJobRead(
        request(),
        vi.fn(async () => jsonResponse({
          schema_id: JOB_READ_RESPONSE_SCHEMA_ID,
          job: JOB,
          specification: SPECIFICATION
        }))
      )).resolves.toEqual({
        status: "response-processing-failure",
        httpStatus: 200,
        message:
          "This client could not verify the selected Job's analysis-input fingerprint. Try loading the analysis input again."
      });
    } finally {
      digestSpy.mockRestore();
    }
  });

  it("does not launder an unexpected fingerprint defect as a read outcome", async () => {
    const defect = new Error("fingerprint invariant failed");
    const digestSpy = vi
      .spyOn(globalThis.crypto.subtle, "digest")
      .mockRejectedValueOnce(defect);
    try {
      await expect(runJobRead(
        request(),
        vi.fn(async () => jsonResponse({
          schema_id: JOB_READ_RESPONSE_SCHEMA_ID,
          job: JOB,
          specification: SPECIFICATION
        }))
      )).rejects.toBe(defect);
    } finally {
      digestSpy.mockRestore();
    }
  });

  it("preserves signed-read authentication failure classification", async () => {
    const response = publicApiResponse(
      JSON.stringify({
        type: "urn:nmr-api:problem:authentication-failed",
        title: "Authentication failed",
        status: 401,
        instance: "urn:nmr-api:request:req-1",
        request_id: "req-1"
      }),
      {
        status: 401,
        headers: {
          "cache-control": "no-store",
          "content-type": "application/problem+json"
        }
      }
    );
    await expect(
      runJobRead(request(), vi.fn(async () => response))
    ).resolves.toMatchObject({ status: "authentication-failure", httpStatus: 401 });
  });

  it.each([403, 404])(
    "preserves HTTP %s as an ordinary Problem result",
    async (status) => {
      const response = publicApiResponse(
        JSON.stringify({
          type: "urn:nmr-api:problem:job-unavailable",
          title: "Job unavailable",
          status,
          instance: `urn:nmr-api:request:req-${status}`,
          request_id: `req-${status}`
        }),
        {
          status,
          headers: {
            "cache-control": "no-store",
            "content-type": "application/problem+json"
          }
        }
      );
      await expect(
        runJobRead(request(), vi.fn(async () => response))
      ).resolves.toMatchObject({ status: "problem", httpStatus: status });
    }
  );

  it("rejects a signed URL outside the requested route before fetch", async () => {
    const fetchImpl = vi.fn();
    await expect(
      runJobRead(
        await signedTestGet("https://api.example.test/v1/jobs/job:one?extra=true"),
        fetchImpl
      )
    ).rejects.toThrow();
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
