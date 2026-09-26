import { mutationEvidenceChecks } from "../helpers/mutation-evidence-checks";
import { describe, expect, it, vi } from "vitest";

import { createApiClient } from "../../../src/api/client";
import {
  JOB_STATE_UPDATE_OPERATION,
  isDefinitiveJobStateUpdateRejectionStatus,
  JOB_STATE_UPDATE_RESPONSE_SCHEMA_ID,
  parseJobStateUpdateBody,
  parseJobStateUpdateRequestUrl
} from "../../../src/api/job-state-update";
import { requireJobRef } from "../../../src/api/job-ref";
import { parseJobSnapshot } from "../../../src/api/job-snapshot";
import {
  buildJobStateUpdateUrl,
  buildUnsignedJobStateUpdateBody,
  runJobStateUpdate
} from "../../../src/api/job-state-update";
import { DuplicateJsonObjectNameError } from "../../../src/protocol/strict-json";
import { publicApiResponse } from "../helpers/public-api-response";
import { signedTestPutWithBody } from "../helpers/signed-request";

const apiClient = createApiClient({ nmrApiOrigin: "https://api.example.test" });
const jobRef = requireJobRef("test Job", "job:one");

function rawJob(state: "open" | "closed" | "cancelled", overrides = {}) {
  return {
    submitter_ref: "principal:one",
    analysis_kind_ref: "nmr",
    created_at: "2026-08-21T10:00:00Z",
    description: "Fixture",
    job_ref: jobRef,
    operation_ref: "operation:one",
    project_ref: "project:one",
    request_fingerprint: `sha256:${"a".repeat(64)}`,
    specification_fingerprint: `sha256:${"b".repeat(64)}`,
    state,
    ...overrides
  };
}

function expectedJob(state: "open" | "closed" = "open") {
  const job = parseJobSnapshot(rawJob(state));
  if (job === undefined) throw new Error("Job fixture must be valid.");
  return job;
}

async function request(state: "open" | "closed") {
  const body = buildUnsignedJobStateUpdateBody(state);
  return {
    ...(await signedTestPutWithBody(
      buildJobStateUpdateUrl(apiClient, { jobRef }),
      body
    )),
    expectedJob: expectedJob(state === "closed" ? "open" : "closed")
  };
}

function response(body: unknown, status = 200): Response {
  return publicApiResponse(JSON.stringify(body), {
    status,
    headers: {
      "cache-control": "no-store",
      "content-type": "application/json"
    }
  });
}

describe("Job-state update", () => {
  it("derives one exact content-bearing PUT from the public contract", () => {
    expect(JOB_STATE_UPDATE_OPERATION).toMatchObject({
      method: "PUT",
      pathTemplate: "/v1/jobs/{job_ref}/state",
      requestBody: "json",
      maxResponseBytes: 65_536
    });
    expect(buildJobStateUpdateUrl(apiClient, { jobRef }))
      .toBe("https://api.example.test/v1/jobs/job:one/state");
    expect(buildUnsignedJobStateUpdateBody("open")).toBe('{"state":"open"}');
    expect(buildUnsignedJobStateUpdateBody("closed")).toBe('{"state":"closed"}');
    expect(() => buildUnsignedJobStateUpdateBody("cancelled" as never))
      .toThrow("requires open or closed");
  });

  it("accepts only a current snapshot in the signed requested state", async () => {
    const fetchImpl = vi.fn(async () => response({
      schema_id: JOB_STATE_UPDATE_RESPONSE_SCHEMA_ID,
      job: rawJob("closed", { description: "Changed concurrently" })
    }));
    await expect(runJobStateUpdate(await request("closed"), fetchImpl))
      .resolves.toMatchObject({
        status: "committed",
        response: { job: { jobRef, state: "closed", description: "Changed concurrently" } }
      });
    expect(fetchImpl).toHaveBeenCalledWith(
      "https://api.example.test/v1/jobs/job:one/state",
      expect.objectContaining({ method: "PUT", body: '{"state":"closed"}' })
    );

    for (const observed of ["open", "cancelled"] as const) {
      await expect(runJobStateUpdate(
        await request("closed"),
        vi.fn(async () => response({
          schema_id: JOB_STATE_UPDATE_RESPONSE_SCHEMA_ID,
          job: rawJob(observed)
        }))
      )).resolves.toMatchObject({ status: "unconfirmed", cause: "malformed-success" });
    }
  });

  it("keeps the contract certainty partition", () => {
    for (const status of [400, 401, 403, 408, 409, 413, 414, 431]) {
      expect(isDefinitiveJobStateUpdateRejectionStatus(status)).toBe(true);
    }
    for (const status of [200, 500, 503]) {
      expect(isDefinitiveJobStateUpdateRejectionStatus(status)).toBe(false);
    }
  });

  it("rejects noncanonical route and body authority before transport", async () => {
    const valid = await request("closed");
    const fetchImpl = vi.fn();
    await expect(runJobStateUpdate({
      ...valid,
      signedRequest: { ...valid.signedRequest, url: `${valid.signedRequest.url}?x=1` }
    }, fetchImpl)).rejects.toThrow("literal Job path scope");
    await expect(runJobStateUpdate({
      ...valid,
      signedRequest: { ...valid.signedRequest, body: '{"state":"cancelled"}' }
    }, fetchImpl)).rejects.toThrow("JobStateUpdateRequestV1");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("keeps route and body scope closed to extra or duplicate authority", () => {
    expect(() => parseJobStateUpdateRequestUrl(
      "https://api.example.test/v1/jobs/job:one/state?retry=true"
    )).toThrow("literal Job path scope");
    expect(() => parseJobStateUpdateBody(
      '{"state":"closed","state":"open"}'
    )).toThrow(DuplicateJsonObjectNameError);
    expect(() => parseJobStateUpdateBody(
      '{"state":"closed","retry":true}'
    )).toThrow("JobStateUpdateRequestV1");
  });

  it("does not admit a successful response for a different Job identity", async () => {
    await expect(runJobStateUpdate(
      await request("closed"),
      vi.fn(async () => response({
        schema_id: JOB_STATE_UPDATE_RESPONSE_SCHEMA_ID,
        job: rawJob("closed", { operation_ref: "operation:other" })
      }))
    )).resolves.toMatchObject({
      status: "unconfirmed",
      cause: "malformed-success"
    });
  });
});

mutationEvidenceChecks(JOB_STATE_UPDATE_OPERATION, () => request("closed"), runJobStateUpdate, isDefinitiveJobStateUpdateRejectionStatus);
