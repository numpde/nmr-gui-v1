import { describe, expect, it, vi } from "vitest";

import { createApiClient } from "../../../src/api/client";
import {
  JOB_DESCRIPTION_UPDATE_RESPONSE_SCHEMA_ID,
  getJobDescriptionUpdateOperation,
  isDefinitiveJobDescriptionUpdateRejectionStatus
} from "../../../src/api/contract";
import {
  buildJobDescriptionUpdateUrl,
  buildUnsignedJobDescriptionUpdateBody,
  runJobDescriptionUpdate,
  type SignedJobDescriptionUpdateRequest
} from "../../../src/api/job-description-update";
import { requireJobDescription } from "../../../src/api/job-description";
import { requireJobRef } from "../../../src/api/job-ref";
import { parseJobSnapshot } from "../../../src/api/job-snapshot";

const API_CLIENT = createApiClient({
  nmrApiOrigin: "https://api.example.test"
});
const JOB_REF = requireJobRef("test Job", "job:one");
const DESCRIPTION = requireJobDescription(
  "test Job description",
  "Updated proton reference calculation"
);
const BODY = buildUnsignedJobDescriptionUpdateBody({
  description: DESCRIPTION
});

function request(
  overrides: Partial<SignedJobDescriptionUpdateRequest> = {}
): SignedJobDescriptionUpdateRequest {
  return {
    method: "PATCH",
    url: buildJobDescriptionUpdateUrl(API_CLIENT, { jobRef: JOB_REF }),
    expectedApiOrigin: API_CLIENT.origin,
    headers: {
      "Content-Type": "application/json",
      "Content-Digest": "sha-256=:digest:",
      "Signature-Input": "sig=(...)",
      Signature: "sig=:signature:"
    },
    body: BODY,
    expectedJob: expectedJob(),
    signal: new AbortController().signal,
    ...overrides
  };
}

function responseJob(
  description: string = DESCRIPTION,
  overrides: Record<string, unknown> = {}
) {
  return {
    actor_ref: "principal:one",
    analysis_kind_ref: "nmr",
    created_at: "2026-07-17T12:00:00Z",
    description,
    job_ref: JOB_REF,
    operation_ref: "operation:one",
    project_ref: "project:alpha",
    request_fingerprint: `sha256:${"a".repeat(64)}`,
    specification_fingerprint: `sha256:${"b".repeat(64)}`,
    state: "submitted",
    ...overrides
  };
}

function expectedJob() {
  const parsed = parseJobSnapshot(responseJob("Original description"));
  if (parsed === undefined) throw new Error("Invalid expected Job fixture.");
  return parsed;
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

describe("Job-description update", () => {
  it("pins selected Job evidence before transport handoff", async () => {
    const signedRequest = request();
    let release!: (response: Response) => void;
    const pending = runJobDescriptionUpdate(
      signedRequest,
      vi.fn(() => new Promise<Response>((resolve) => { release = resolve; }))
    );
    signedRequest.expectedJob = parseJobSnapshot(responseJob("Replacement"))!;
    release(jsonResponse({
      schema_id: JOB_DESCRIPTION_UPDATE_RESPONSE_SCHEMA_ID,
      job: responseJob()
    }));

    await expect(pending).resolves.toMatchObject({ status: "success" });
  });

  it("derives one content-bearing PATCH from the public contract", () => {
    expect(getJobDescriptionUpdateOperation()).toEqual({
      method: "PATCH",
      pathTemplate: "/v1/jobs/{job_ref}",
      maxResponseBytes: 65_536
    });
    expect(buildJobDescriptionUpdateUrl(API_CLIENT, { jobRef: JOB_REF }))
      .toBe("https://api.example.test/v1/jobs/job:one");
    expect(BODY).toBe(JSON.stringify({ description: DESCRIPTION }));
    expect(() =>
      buildUnsignedJobDescriptionUpdateBody({ description: "" as never })
    ).toThrow("Job description must match the API JobDescription contract.");
    for (const status of [400, 401, 403, 413, 431]) {
      expect(isDefinitiveJobDescriptionUpdateRejectionStatus(status)).toBe(true);
    }
    for (const status of [200, 404, 409, 500, 502, 503]) {
      expect(isDefinitiveJobDescriptionUpdateRejectionStatus(status)).toBe(false);
    }
  });

  it("sends the exact signed PATCH and accepts only the requested current value", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({
        schema_id: JOB_DESCRIPTION_UPDATE_RESPONSE_SCHEMA_ID,
        job: responseJob()
      })
    );

    const result = await runJobDescriptionUpdate(request(), fetchImpl);
    expect(result).toMatchObject({
        status: "success",
        httpStatus: 200,
        response: {
          job: { jobRef: JOB_REF, description: DESCRIPTION }
        }
      });
    if (result.status !== "success") throw new Error("Expected description update.");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.response)).toBe(true);
    expect(fetchImpl).toHaveBeenCalledWith(
      "https://api.example.test/v1/jobs/job:one",
      expect.objectContaining({
        method: "PATCH",
        body: BODY,
        credentials: "omit",
        redirect: "error"
      })
    );
  });

  it("distinguishes a definitive rejection from an unconfirmed response", async () => {
    await expect(runJobDescriptionUpdate(
      request(),
      vi.fn(async () => jsonResponse({
        schema_id: JOB_DESCRIPTION_UPDATE_RESPONSE_SCHEMA_ID,
        job: responseJob("Different current value")
      }))
    )).resolves.toMatchObject({
      status: "unconfirmed",
      cause: "malformed-success"
    });

    await expect(runJobDescriptionUpdate(
      request(),
      vi.fn(async () => jsonResponse({
        type: "about:blank",
        title: "Denied",
        status: 403,
        instance: "/v1/jobs/job:one",
        request_id: "request:one"
      }, 403))
    )).resolves.toMatchObject({
      status: "rejected",
      httpStatus: 403
    });

    await expect(runJobDescriptionUpdate(
      request(),
      vi.fn(async () => jsonResponse({
        type: "about:blank",
        title: "Unavailable",
        status: 503,
        instance: "/v1/jobs/job:one",
        request_id: "request:one"
      }, 503))
    )).resolves.toMatchObject({
      status: "unconfirmed",
      cause: "problem",
      httpStatus: 503
    });
  });

  it("rejects changed immutable Job facts in a successful response", async () => {
    await expect(runJobDescriptionUpdate(
      request(),
      vi.fn(async () => jsonResponse({
        schema_id: JOB_DESCRIPTION_UPDATE_RESPONSE_SCHEMA_ID,
        job: responseJob(DESCRIPTION, { actor_ref: "principal:other" })
      }))
    )).resolves.toMatchObject({
      status: "unconfirmed",
      cause: "malformed-success"
    });
  });
});
