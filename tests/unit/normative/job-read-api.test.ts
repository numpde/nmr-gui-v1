import { describe, expect, it, vi } from "vitest";

import { createApiClient } from "../../../src/api/client";
import { JOB_READ_RESPONSE_SCHEMA_ID } from "../../../src/api/contract";
import {
  buildJobReadUrl,
  runJobRead,
  type SignedJobReadRequest
} from "../../../src/api/job-read";
import { requireJobRef } from "../../../src/api/job-ref";

const API_CLIENT = createApiClient({ nmrApiOrigin: "https://api.example.test" });
const JOB_REF = requireJobRef("test Job reference", "job:one");
const JOB = {
  actor_ref: "principal:one",
  analysis_kind_ref: "nmr",
  created_at: "2026-07-15T00:00:00Z",
  description: "Proton reference calculation",
  job_ref: JOB_REF,
  operation_ref: "operation:one",
  project_ref: "project:one",
  request_fingerprint: `sha256:${"a".repeat(64)}`,
  specification_fingerprint: `sha256:${"b".repeat(64)}`,
  state: "submitted"
};

function request(overrides: Partial<SignedJobReadRequest> = {}): SignedJobReadRequest {
  return {
    method: "GET",
    url: buildJobReadUrl(API_CLIENT, { jobRef: JOB_REF }),
    expectedApiOrigin: API_CLIENT.origin,
    headers: { "Signature-Input": "sig=(...)", Signature: "sig=:value:" },
    signal: new AbortController().signal,
    ...overrides
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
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
          job: JOB
        })
      )
    );

    expect(result).toEqual({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: JOB_READ_RESPONSE_SCHEMA_ID,
        job: {
          actorRef: "principal:one",
          analysisKindRef: "nmr",
          createdAt: "2026-07-15T00:00:00Z",
          description: "Proton reference calculation",
          jobRef: JOB_REF,
          operationRef: "operation:one",
          projectRef: "project:one",
          requestFingerprint: `sha256:${"a".repeat(64)}`,
          specificationFingerprint: `sha256:${"b".repeat(64)}`,
          state: "submitted"
        }
      }
    });
    if (result.status !== "success") throw new Error("Expected Job read.");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.response)).toBe(true);
  });

  it.each([
    { schema_id: "wrong", job: JOB },
    { schema_id: JOB_READ_RESPONSE_SCHEMA_ID, job: { ...JOB, description: "" } },
    { schema_id: JOB_READ_RESPONSE_SCHEMA_ID, job: { ...JOB, job_ref: "job:other" } },
    { schema_id: JOB_READ_RESPONSE_SCHEMA_ID, job: { ...JOB, extra: true } },
    { schema_id: JOB_READ_RESPONSE_SCHEMA_ID, job: JOB, extra: true }
  ])("rejects response drift", async (body) => {
    await expect(
      runJobRead(request(), vi.fn(async () => jsonResponse(body)))
    ).resolves.toMatchObject({ status: "malformed-success", httpStatus: 200 });
  });

  it("rejects duplicate response members", async () => {
    const response = new Response(
      `{"schema_id":${JSON.stringify(JOB_READ_RESPONSE_SCHEMA_ID)},"job":${JSON.stringify(JOB)},"job":${JSON.stringify(JOB)}}`,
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

  it("preserves signed-read authentication failure classification", async () => {
    const response = new Response(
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
      const response = new Response(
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
        request({ url: "https://api.example.test/v1/jobs/job:one?extra=true" }),
        fetchImpl
      )
    ).rejects.toThrow();
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
