import { describe, expect, it, vi } from "vitest";
import { runUploadDescriptionUpdate } from "../../../src/api/upload-description-update";
import { parseUploadMetadata } from "../../../src/api/upload-metadata";
import { signedTestPatch } from "../helpers/signed-request";
import { publicApiResponse } from "../helpers/public-api-response";

const metadata = {
  upload_ref: `upload:sha256:${"a".repeat(64)}`, project_ref: "project:alpha",
  creator_ref: "principal:owner", description: "", byte_length: 3,
  created_at: "2026-09-09T00:00:00Z", content_hash: null, finalized_at: null
};
const upload = parseUploadMetadata(metadata)!;
async function request(description = "") {
  return { ...await signedTestPatch(`https://api.example.test/v1/uploads/${upload.uploadRef}`, JSON.stringify({ description })), upload };
}
function response(extra: object = {}) {
  return vi.fn(async () => publicApiResponse(JSON.stringify({
    ...metadata, schema_id: "nmr.upload.metadata.response.v1", ...extra
  }), { status: 200, headers: { "content-type": "application/json", "cache-control": "no-store" } }));
}
describe("Upload description replacement", () => {
  it("allows clearing and pending-to-finalized advancement", async () => {
    expect(await runUploadDescriptionUpdate(await request(), response({
      content_hash: `sha256:${"b".repeat(64)}`, finalized_at: "2026-09-09T01:00:00Z"
    }))).toMatchObject({ status: "success", response: { description: "" } });
  });
  it.each([{ description: "different" }, { byte_length: 4 }, { project_ref: "project:other" }])(
    "treats an uncorrelated confirmation as unconfirmed %j", async extra => {
      expect(await runUploadDescriptionUpdate(await request(), response(extra))).toMatchObject({ status: "unconfirmed" });
    });
  it("does not mistake a lost response for rejection", async () => {
    expect(await runUploadDescriptionUpdate(await request("new"), async () => { throw new TypeError("offline"); }))
      .toMatchObject({ status: "unconfirmed" });
  });
});
