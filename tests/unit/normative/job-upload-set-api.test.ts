import { describe, expect, it, vi } from "vitest";
import { createApiClient } from "../../../src/api/client";
import { requireJobRef } from "../../../src/api/job-ref";
import { buildJobUploadSetBody, buildJobUploadSetUrl, runJobUploadSetRead, runJobUploadSetReplace } from "../../../src/api/job-upload-set";
import { isUploadRef } from "../../../src/api/upload-metadata";
import { importClientSigningJson } from "../../../src/auth/client-signing-credential";
import { buildRfc9421SigningMaterial, signRfc9421SigningMaterial } from "../../../src/auth/rfc9421-signing";
import { createSignedRequestPreparer } from "../../../src/features/workspace/signed-request-preparation";
import { CLIENT_SIGNING_JSON } from "../helpers/client-signing-credential";
import { publicApiResponse } from "../helpers/public-api-response";

const credential = await importClientSigningJson(CLIENT_SIGNING_JSON);
const api = createApiClient({ nmrApiOrigin: "https://api.example.test" });
const jobRef = requireJobRef("test Job", "job:attachments");
const refs = ["a", "b"].map((hex) => {
  const ref = `upload:sha256:${hex.repeat(64)}`;
  if (!isUploadRef(ref)) throw new Error("Invalid test Upload reference.");
  return ref;
});
const preparer = createSignedRequestPreparer({ buildSigningMaterial: buildRfc9421SigningMaterial, signSigningMaterial: signRfc9421SigningMaterial });
const url = buildJobUploadSetUrl(api, jobRef);
const context = { jobRef, expectedApiOrigin: api.origin, signal: new AbortController().signal };
const response = (upload_refs: unknown) => publicApiResponse(JSON.stringify({
  schema_id: "nmr.job.upload_set.response.v1", upload_refs
}), { status: 200, headers: { "content-type": "application/json", "cache-control": "no-store" } });

describe("complete Job attachment API boundary", () => {
  it("admits an empty or complete unique set and rejects duplicate, invalid and oversized sets", async () => {
    const signedRequest = await preparer.get({ credential, expectedApiOrigin: api.origin, url });
    for (const set of [[], refs]) {
      expect(await runJobUploadSetRead({ ...context, signedRequest }, vi.fn(async () => response(set))))
        .toMatchObject({ status: "success", response: set });
    }
    for (const set of [[refs[0], refs[0]], ["invalid"], Array.from({ length: 65 }, (_, n) => `upload:sha256:${n.toString(16).padStart(64, "0")}`)]) {
      expect(await runJobUploadSetRead({ ...context, signedRequest }, vi.fn(async () => response(set))))
        .not.toMatchObject({ status: "success" });
    }
  });

  it("correlates replacement to the signed complete set independently of response order", async () => {
    const intended = [...refs];
    const signedRequest = await preparer.json({ credential, expectedApiOrigin: api.origin, url,
      method: "PUT", body: buildJobUploadSetBody(intended) });
    intended.pop();
    expect(await runJobUploadSetReplace({ ...context, signedRequest }, vi.fn(async () => response([...refs].reverse()))))
      .toMatchObject({ status: "success", response: [...refs].reverse() });
    expect(await runJobUploadSetReplace({ ...context, signedRequest }, vi.fn(async () => response(intended))))
      .toMatchObject({ status: "unconfirmed", httpStatus: 200 });
  });

  it("requires readback when a replacement response is lost", async () => {
    const signedRequest = await preparer.json({ credential, expectedApiOrigin: api.origin, url,
      method: "PUT", body: buildJobUploadSetBody(refs) });
    expect(await runJobUploadSetReplace({ ...context, signedRequest }, vi.fn(async () => { throw new TypeError("Network error"); })))
      .toMatchObject({ status: "unconfirmed", transportCause: "network-error" });
  });
});


it.each(["verified", "missing-cache-control", "unknown-code"])(
  "preserves useful input requirements with qualified %s evidence", async evidence => {
    const detail = "The request body must contain exactly one field named upload_refs.";
    const signedRequest = await preparer.json({ credential, expectedApiOrigin: api.origin, url,
      method: "PUT", body: buildJobUploadSetBody(refs) });
    const result = await runJobUploadSetReplace({ ...context, signedRequest }, vi.fn(async () => publicApiResponse(JSON.stringify({
      type: "urn:nmr-api:problem:bad-request", title: "Bad request", status: 400,
      instance: `/v1/jobs/${jobRef}/uploads`, request_id: "input-error-test",
      code: evidence === "unknown-code" ? "unknown_error" : "job_upload_set_replace_request_invalid", detail
    }), { status: 400, headers: { "content-type": "application/problem+json", "x-request-id": "input-error-test",
      ...(evidence === "missing-cache-control" ? {} : { "cache-control": "no-store" }) } })));
    expect(result.status).toBe(evidence === "verified" ? "rejected" : "unconfirmed");
    if (result.status === "success") throw new Error("Expected rejection evidence.");
    expect(result.message).toContain("Job attachment update");
    expect(result.message).toContain(detail);
    expect(result.message.includes("Unverified response explanation:")).toBe(evidence !== "verified");
    expect(result.evidence?.problem.requestId).toBe("input-error-test");
  }
);
