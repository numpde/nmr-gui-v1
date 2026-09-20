import { describe, expect, it, vi } from "vitest";
import { requireOperationRef } from "../../../src/api/operation-ref";
import { createApiClient } from "../../../src/api/client";
import { buildUploadOperationUrl, buildUploadReservationBody, runUploadCreate, runUploadFinalize, runUploadPublishCapability } from "../../../src/api/upload-transfer-api";
import { runUploadBytePublication } from "../../../src/api/upload-byte-publication";
import { isUploadRef } from "../../../src/api/upload-metadata";
import { importClientSigningJson } from "../../../src/auth/client-signing-credential";
import { buildRfc9421SigningMaterial, signRfc9421SigningMaterial } from "../../../src/auth/rfc9421-signing";
import { createSignedRequestPreparer } from "../../../src/features/workspace/signed-request-preparation";
import { projectRef } from "../helpers/public-api-refs";
import { CLIENT_SIGNING_JSON } from "../helpers/client-signing-credential";
import { publicApiResponse } from "../helpers/public-api-response";
import { publicProblemResponse } from "../helpers/public-problem-response";
import { requirePublicApiOperation } from "../../../src/api/public-contract-source";

const credential = await importClientSigningJson(CLIENT_SIGNING_JSON);
const api = createApiClient({ nmrApiOrigin: "https://api.example.test" });
const preparer = createSignedRequestPreparer({ buildSigningMaterial: buildRfc9421SigningMaterial, signSigningMaterial: signRfc9421SigningMaterial });
const ref = `upload:sha256:${"a".repeat(64)}`;
if (!isUploadRef(ref)) throw new Error("Invalid test reference.");
const upload = { uploadRef: ref, projectRef: projectRef("project:alpha"), byteLength: 3, createdAt: "2026-09-09T00:00:00Z" };
async function request(operation: "finalize" | "publish-capability") {
  return { upload, expectedApiOrigin: api.origin, signal: new AbortController().signal,
    signedRequest: await preparer.post({ credential, expectedApiOrigin: api.origin, url: buildUploadOperationUrl(api, upload.uploadRef, operation) }) };
}
const grant = { uploadRef: upload.uploadRef, uploadUrl: "https://store.example.test/bytes", capability: "secret-bearer", expectedByteLength: 3 };
const grantBody = { schema_id: "nmr.upload.publish_capability.response.v1", upload_ref: upload.uploadRef,
  method: "PUT", upload_url: grant.uploadUrl, capability: grant.capability, expected_byte_length: 3, expires_at: "2026-09-09T00:05:00Z" };
const jsonResponse = (body: unknown) => publicApiResponse(JSON.stringify(body), {
  status: 200, headers: { "content-type": "application/json", "cache-control": "no-store" }
});

describe("Upload transfer API boundaries", () => {
  it("admits a correlated transient grant and rejects foreign or unsafe grants", async () => {
    const input = await request("publish-capability");
    expect(await runUploadPublishCapability(input, vi.fn(async () => jsonResponse(grantBody)))).toMatchObject({ status: "success", response: grant });
    for (const change of [{ expected_byte_length: 4 }, { upload_url: "https://user:secret@store.example.test/bytes" }, { capability: "" }, { method: "GET" }]) {
      expect(await runUploadPublishCapability(input, vi.fn(async () => jsonResponse({ ...grantBody, ...change })))).toMatchObject({ status: "unconfirmed", httpStatus: 200 });
    }
  });

  it("preserves finalization HTTP 500 even with an invalid problem body", async () => {
    const result = await runUploadFinalize(await request("finalize"), vi.fn(async () => publicApiResponse("broken", {
      status: 500, headers: { "content-type": "application/problem+json", "cache-control": "no-store", "x-request-id": "test-diagnosis" }
    })));
    expect(result).toMatchObject({ status: "unconfirmed", httpStatus: 500, evidence: { problem: { requestId: "test-diagnosis" } } });
  });

  it("rejects finalization for changed bytes or another Upload", async () => {
    const body = { schema_id: "nmr.upload.finalize.response.v1", upload_ref: upload.uploadRef,
      project_ref: upload.projectRef, byte_length: 3, content_hash: `sha256:${"b".repeat(64)}`,
      created_at: upload.createdAt, finalized_at: "2026-09-09T00:01:00Z", replayed: false };
    const input = await request("finalize");
    expect(await runUploadFinalize(input, vi.fn(async () => jsonResponse(body)))).toMatchObject({ status: "success" });
    for (const change of [{ byte_length: 4 }, { upload_ref: `upload:sha256:${"c".repeat(64)}` }, { project_ref: "project:other" }]) {
      expect(await runUploadFinalize(input, vi.fn(async () => jsonResponse({ ...body, ...change })))).toMatchObject({ status: "unconfirmed" });
    }
  });

  it("sends the exact Blob without signing headers or browser credentials", async () => {
    const file = new Blob([new Uint8Array([0, 128, 255])]);
    const fetchImpl = vi.fn(async () => new Response(null, { status: 201 }));
    expect(await runUploadBytePublication({ file, grant, signal: new AbortController().signal }, fetchImpl)).toEqual({ status: "success", httpStatus: 201 });
    expect(fetchImpl).toHaveBeenCalledWith(grant.uploadUrl, expect.objectContaining({
      body: file, credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
      headers: { Authorization: "Bearer secret-bearer", "Content-Type": "application/octet-stream" }
    }));
  });

  it("keeps confirmed publication authoritative when body cleanup fails", async () => {
    const response = new Response("unexpected body", { status: 201 });
    vi.spyOn(response.body!, "cancel").mockRejectedValue(new Error("Cleanup failed"));
    expect(await runUploadBytePublication({ file: new Blob(["abc"]), grant, signal: new AbortController().signal },
      vi.fn(async () => response))).toEqual({ status: "success", httpStatus: 201 });
  });
});

it.each(["publish-capability", "finalize"] as const)(
  "keeps %s receipt correlation bound to the original Upload across transport", async (operation) => {
    const original = { ...upload };
    const input = { ...await request(operation), upload: original };
    const fetchImpl = vi.fn(async () => {
      original.uploadRef = `upload:sha256:${"d".repeat(64)}` as typeof original.uploadRef;
      original.byteLength = 999;
      return jsonResponse(operation === "publish-capability" ? grantBody : {
        schema_id: "nmr.upload.finalize.response.v1", upload_ref: upload.uploadRef,
        project_ref: upload.projectRef, byte_length: upload.byteLength,
        content_hash: `sha256:${"b".repeat(64)}`, created_at: upload.createdAt,
        finalized_at: "2026-09-09T00:01:00Z", replayed: false
      });
    });
    const result = operation === "publish-capability"
      ? await runUploadPublishCapability(input, fetchImpl)
      : await runUploadFinalize(input, fetchImpl);
    expect(result).toMatchObject({ status: "success", response: { uploadRef: upload.uploadRef } });
    if (operation === "finalize") expect(result).toMatchObject({ response: { byteLength: upload.byteLength } });
  }
);

it("keeps reservation receipt correlation bound to the signed request across transport", async () => {
  const reservation = { operationRef: requireOperationRef("test operation", "operation:upload-one"),
    projectRef: upload.projectRef, byteLength: upload.byteLength, filename: "spectrum.bin.zip", mediaType: "application/zip", description: "" };
  const signedRequest = await preparer.json({ credential, expectedApiOrigin: api.origin,
    method: "POST", url: api.url("/v1/uploads"), body: buildUploadReservationBody(reservation) });
  const result = await runUploadCreate({ signedRequest, reservation, principalRef: credential.principalRef,
    expectedApiOrigin: api.origin, signal: new AbortController().signal }, vi.fn(async () => {
      reservation.projectRef = projectRef("project:changed");
      reservation.byteLength = 999;
      return publicApiResponse(JSON.stringify({
        schema_id: "nmr.upload.create.response.v1", upload_ref: upload.uploadRef,
        project_ref: upload.projectRef, operation_ref: "operation:upload-one",
        request_fingerprint: `sha256:${"c".repeat(64)}`, creator_ref: credential.principalRef,
        byte_length: upload.byteLength, created_at: upload.createdAt, replayed: false
      }), { status: 201, headers: { "content-type": "application/json", "cache-control": "no-store" } });
    }));
  expect(result).toMatchObject({ status: "success", response: upload });
});

it.each([429, 502, 503, 504])("explains HTTP %s from the byte service while preserving finalization recovery", async (status) => {
  const fetch = vi.fn(async () => new Response("private-store-detail", { status }));
  const result = await runUploadBytePublication({ file: new Blob(["abc"]), grant, signal: new AbortController().signal }, fetch);
  expect(result.status).toBe("unconfirmed");
  if (result.status !== "unconfirmed") throw new Error("Expected unconfirmed publication.");
  expect(result.message).toContain(String(status));
  expect(result.message).toContain("file may have arrived");
  expect(result.message).toContain("Select Finalize upload");
  expect(result.message).not.toContain("private-store-detail");
  expect(result.message).not.toMatch(/send.*again|API/);
  expect(fetch).toHaveBeenCalledOnce();
});


it.each([
  ["upload_publish_already_finalized", "This Upload is already finalized and cannot accept another file transfer. This request did not issue an upload link or change the Upload. If you need to upload the file again or upload a different file, create a new Upload and transfer the file to it. Finalization alone does not confirm that the stored file is still available."],
  ["upload_publish_removal_scheduled", "This Upload is scheduled for storage removal and cannot accept a file transfer. This request did not issue an upload link or change the Upload. The API cannot cancel this removal; retrying this request will not make the Upload accept transfers. This does not confirm whether a stored file exists or has been removed. To upload your file, create a new Upload and transfer your copy to it."]
] as const)("preserves the disclosed publication cause %s", async (code, detail) => {
  for (const verified of [true, false]) {
    const response = publicProblemResponse(requirePublicApiOperation("/v1/uploads/{upload_ref}/publish-capability", "post"), 409, {
      code, detail, requestId: "publication-conflict"
    });
    if (!verified) response.headers.delete("cache-control");
    const result = await runUploadPublishCapability(await request("publish-capability"), vi.fn(async () => response));
    expect(result.status).toBe(verified ? "rejected" : "unconfirmed");
    if (result.status === "success") throw new Error("Expected conflict.");
    expect(result.message).toContain(detail);
    expect(result.message.includes("Unverified response explanation:")).toBe(!verified);
    expect(result.message).not.toContain("finalized or marked for removal");
    expect(result.evidence?.problem.requestId).toBe("publication-conflict");
  }
});

it("retains a bounded transfer error while removing bearer material", async () => {
  const result = await runUploadBytePublication({ file: new Blob(["abc"]), grant, signal: new AbortController().signal },
    vi.fn(async () => new Response(JSON.stringify({ code: "upload_transfer_publish_effect_uncertain",
      detail: `Inspect storage before proceeding. ${grant.capability}` }), { status: 503,
      headers: { "content-type": "application/json", "cache-control": "no-store" } })));
  expect(result).toMatchObject({ status: "unconfirmed", transferProblem: {
    code: "upload_transfer_publish_effect_uncertain", detail: "Inspect storage before proceeding. [redacted]"
  } });
  if (result.status !== "unconfirmed") throw new Error("Expected recovery.");
  expect(result.message).toContain("Inspect storage before proceeding.");
  expect(JSON.stringify(result)).not.toContain(grant.capability);
  expect(result.message).not.toContain("Select Finalize upload");
});

it.each([
  ["duplicate keys", '{"code":"first","code":"second","detail":"private detail"}'],
  ["extra fields", '{"code":"transfer_error","detail":"private detail","extra":true}'],
  ["oversized body", JSON.stringify({ code: "transfer_error", detail: "x".repeat(64 * 1024) })],
  ["invalid UTF-8", new Uint8Array([255])]
] as const)("keeps %s transfer errors unconfirmed without displaying their body", async (_name, body) => {
  const result = await runUploadBytePublication({ file: new Blob(["abc"]), grant, signal: new AbortController().signal },
    vi.fn(async () => new Response(body, { status: 503, headers: { "content-type": "application/json", "cache-control": "no-store" } })));
  expect(result).toMatchObject({ status: "unconfirmed", httpStatus: 503 });
  expect(result).not.toHaveProperty("transferProblem");
  expect(JSON.stringify(result)).not.toContain("private detail");
});

it.each(["publish-capability", "finalize"] as const)("preserves qualified diagnostic explanations without trusting %s refusal evidence", async operation => {
  for (const evidence of ["verified", "cache-drift", "informative", "malformed"] as const) {
    const response = publicProblemResponse(requirePublicApiOperation(`/v1/uploads/{upload_ref}/${operation}`, "post"), 404,
      { code: "resource_not_found", detail: "The requested Upload is not visible to this user." });
    let actual = response;
    if (evidence === "cache-drift") actual.headers.delete("cache-control");
    if (evidence === "informative") {
      const body = await response.json();
      actual = publicApiResponse(JSON.stringify({ ...body, code: "future_visibility_cause" }), { status: 404, headers: response.headers });
    }
    if (evidence === "malformed") actual = publicApiResponse("<html>private-intermediary-page</html>", { status: 404, headers: response.headers });
    const run = operation === "finalize" ? runUploadFinalize : runUploadPublishCapability;
    const result = await run(await request(operation), vi.fn(async () => actual));
    expect(result.status).toBe(evidence === "verified" ? "rejected" : "unconfirmed");
    if (result.status === "success") throw new Error("Expected failure.");
    if (evidence === "malformed") expect(result.message).not.toContain("private-intermediary-page");
    else expect(result.message).toContain("The requested Upload is not visible to this user.");
    if (evidence === "cache-drift" || evidence === "informative") {
      expect(result.message).toContain("Unverified response explanation:");
      expect(result.message).toContain("The API may have accepted the request.");
    }
  }
});
