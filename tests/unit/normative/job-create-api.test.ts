import {
  JOB_CREATE_OPERATION,
  isDefinitiveJobCreateRejectionStatus
} from "../../../src/api/job-create";
import { mutationEvidenceChecks } from "../helpers/mutation-evidence-checks";
import { describe, expect, it, vi } from "vitest";

import { createApiClient } from "../../../src/api/client";
import {
  JOB_CREATE_RESPONSE_SCHEMA_ID
} from "../../../src/api/job-create";
import {
  buildJobCreateUrl,
  buildUnsignedJobCreateBody,
  runJobCreate,
  type SignedJobCreateRequest
} from "../../../src/api/job-create";
import { requireJobDescription } from "../../../src/api/job-description";
import { jobSpecificationFingerprint } from "../../../src/api/job-specification";
import { requireOperationRef } from "../../../src/api/operation-ref";
import { publicApiResponse } from "../helpers/public-api-response";
import { signedTestPost } from "../helpers/signed-request";
import { testJobSpecification } from "../helpers/job-specification";
import { analysisKindRef, projectRef } from "../helpers/public-api-refs";

const API_ORIGIN = "https://api.example.test";
const ACTOR_REF = "principal:user:test-user";
const OPERATION_REF = requireOperationRef("test operation", "operation:one");
const PROJECT_REF = projectRef("project:alpha");
const ANALYSIS_KIND_REF = analysisKindRef("nmr");
const DESCRIPTION = requireJobDescription("test description", "Proton reference");
const SPECIFICATION = testJobSpecification("1H NMR: delta 7.45 (m, 5H)");
const BODY = buildUnsignedJobCreateBody({
  operationRef: OPERATION_REF,
  projectRef: PROJECT_REF,
  analysisKindRef: ANALYSIS_KIND_REF,
  description: DESCRIPTION,
  specification: SPECIFICATION
});
const URL = `${API_ORIGIN}/v1/jobs`;
const REQUEST_FINGERPRINT = `sha256:${"a".repeat(64)}`;

async function request(
  overrides: Partial<SignedJobCreateRequest> = {}
): Promise<SignedJobCreateRequest> {
  return {
    ...(await signedTestPost(URL, BODY)),
    expectedActorRef: ACTOR_REF,
    ...overrides
  };
}

async function successBody(
  httpStatus: 200 | 201,
  overrides: Record<string, unknown> = {}
): Promise<string> {
  return JSON.stringify({
    schema_id: JOB_CREATE_RESPONSE_SCHEMA_ID,
    submitter_ref: ACTOR_REF,
    analysis_kind_ref: ANALYSIS_KIND_REF,
    created_at: "2026-08-07T10:00:00Z",
    job_ref: "job:server-assigned",
    operation_ref: OPERATION_REF,
    project_ref: PROJECT_REF,
    replayed: httpStatus === 200,
    request_fingerprint: REQUEST_FINGERPRINT,
    specification_fingerprint: await jobSpecificationFingerprint(SPECIFICATION),
    ...overrides
  });
}

function response(body: string | null, status: number): Response {
  return publicApiResponse(body, {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store"
    }
  });
}

describe("Job-create API", () => {
  it("builds the contract-owned POST and omits caller Job identity", () => {
    expect(buildJobCreateUrl(createApiClient({ nmrApiOrigin: API_ORIGIN }))).toBe(URL);
    expect(JSON.parse(BODY)).toEqual({
      operation_ref: OPERATION_REF,
      project_ref: PROJECT_REF,
      analysis_kind_ref: ANALYSIS_KIND_REF,
      description: DESCRIPTION,
      specification: SPECIFICATION,
      state: "closed"
    });
    expect(BODY).not.toContain("job_ref");
  });

  it("accepts a fresh create with a server-assigned Job reference", async () => {
    const fetchImpl = vi.fn(async () => response(await successBody(201), 201));

    await expect(runJobCreate(await request(), fetchImpl)).resolves.toMatchObject({
      status: "committed",
      httpStatus: 201,
      response: {
        submitterRef: ACTOR_REF,
        jobRef: "job:server-assigned",
        operationRef: OPERATION_REF,
        replayed: false
      }
    });
    expect(fetchImpl).toHaveBeenCalledWith(URL, expect.objectContaining({
      method: "POST",
      body: BODY,
      cache: "no-store",
      credentials: "omit",
      redirect: "error"
    }));
  });

  it("accepts an exact replay only as HTTP 200 replayed=true", async () => {
    await expect(runJobCreate(
      await request(),
      vi.fn(async () => response(await successBody(200), 200))
    )).resolves.toMatchObject({
      status: "committed",
      httpStatus: 200,
      response: { replayed: true, jobRef: "job:server-assigned" }
    });
  });

  it.each([
    [201, { replayed: true }],
    [200, { replayed: false }],
    [201, { submitter_ref: "principal:user:other" }],
    [201, { operation_ref: "operation:other" }],
    [201, { job_ref: "not-a-job" }]
  ] as const)("keeps an unverifiable committed response unconfirmed", async (status, overrides) => {
    await expect(runJobCreate(
      await request(),
      vi.fn(async () => response(await successBody(status, overrides), status))
    )).resolves.toMatchObject({
      status: "unconfirmed",
      cause: "malformed-success",
      httpStatus: status
    });
  });

  it("keeps unpublished success status unconfirmed", async () => {
    await expect(runJobCreate(
      await request(),
      vi.fn(async () => response(await successBody(201), 202))
    )).resolves.toMatchObject({
      status: "unconfirmed",
      cause: "malformed-success",
      httpStatus: 202
    });
  });

  it("rejects signed route or actor drift before fetch", async () => {
    const fetchImpl = vi.fn();
    const signed = await signedTestPost(`${URL}?unexpected=1`, BODY);
    await expect(runJobCreate({
      ...signed,
      expectedActorRef: ACTOR_REF
    }, fetchImpl)).rejects.toThrow(/Job-create route/u);
    expect(fetchImpl).not.toHaveBeenCalled();

    await expect(runJobCreate({
      ...(await signedTestPost(URL, BODY)),
      expectedActorRef: "principal:\u200Bbad"
    }, fetchImpl)).rejects.toThrow(/expected actor/u);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("keeps transport failure unconfirmed so the exact request can be retried", async () => {
    await expect(runJobCreate(
      await request(),
      vi.fn(async () => { throw new TypeError("Failed to fetch"); })
    )).resolves.toEqual({
      status: "unconfirmed",
      cause: "network-error",
      message:
        "The API may have received the submission, but the connection failed before a response was received. The Job may have been created. Retry the same submission."
    });
  });
});

mutationEvidenceChecks(JOB_CREATE_OPERATION, request, runJobCreate, isDefinitiveJobCreateRejectionStatus);
