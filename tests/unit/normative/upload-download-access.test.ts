import { expect, it, vi } from "vitest";
import { runUploadDownloadAccess, buildUploadDownloadUrl } from "../../../src/api/upload-download";
import { createApiClient } from "../../../src/api/client";
import { isUploadRef } from "../../../src/api/upload-metadata";
import { importClientSigningJson } from "../../../src/auth/client-signing-credential";
import { buildRfc9421SigningMaterial, signRfc9421SigningMaterial } from "../../../src/auth/rfc9421-signing";
import { createSignedRequestPreparer } from "../../../src/features/workspace/signed-request-preparation";
import { projectRef } from "../helpers/public-api-refs";
import { CLIENT_SIGNING_JSON } from "../helpers/client-signing-credential";
import { publicApiResponse } from "../helpers/public-api-response";
const credential = await importClientSigningJson(CLIENT_SIGNING_JSON);
const api = createApiClient({ nmrApiOrigin: "https://api.example.test" });
const preparer = createSignedRequestPreparer({ buildSigningMaterial: buildRfc9421SigningMaterial, signSigningMaterial: signRfc9421SigningMaterial });
const ref = `upload:sha256:${"a".repeat(64)}`;
if (!isUploadRef(ref)) throw new Error("Invalid test reference.");
const upload = { description: "", creatorRef: "principal:owner",
  contentHash: `sha256:${"b".repeat(64)}`, finalizedAt: "2026-09-09T01:00:00Z", uploadRef: ref, projectRef: projectRef("project:alpha"), byteLength: 3, createdAt: "2026-09-09T00:00:00Z" };

const request = { upload, expectedApiOrigin: api.origin, signal: new AbortController().signal,
  signedRequest: await preparer.post({ credential, expectedApiOrigin: api.origin, url: buildUploadDownloadUrl(api, upload.uploadRef) }) };
const grant = { schema_id: "nmr.upload.attachment_capability.response.v1", upload_ref: upload.uploadRef,
  method: "POST", attachment_url: `${api.origin}/upload/v1/uploads/${ref}/attachment`, filename: "spectrum.zip", media_type: "application/zip", byte_length: 3, content_hash: upload.contentHash,
  capability: "secret-bearer", expires_at: "2099-01-01T00:00:00Z" };
function response(extra: object = {}) {
  return vi.fn(async () => publicApiResponse(JSON.stringify({ ...grant, ...extra }),
    { status: 200, headers: { "content-type": "application/json", "cache-control": "no-store" } }));
}
it("admits an exact download capability", async () => {
  expect(await runUploadDownloadAccess(request, response())).toEqual({ status: "success", httpStatus: 200,
    response: { attachmentUrl: grant.attachment_url, capability: "secret-bearer" } });
});
it.each([{ filename: "../escape.zip" }, { media_type: "application/zip; charset=utf8" }, { attachment_url: "https://other.test/upload" }, { byte_length: 4 }, { method: "PUT" }, { content_hash: `sha256:${"c".repeat(64)}` },
  { attachment_url: "https://store.test/upload?bearer=secret" }, { attachment_url: "https://user:pass@store.test/file" }])(
  "rejects changed byte facts or unsafe transfer targets %j", async extra => {
    expect(await runUploadDownloadAccess(request, response(extra))).toMatchObject({ status: "unconfirmed" });
  });
