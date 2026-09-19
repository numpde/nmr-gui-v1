import { describe, expect, it, vi } from "vitest";
import { runUploadRead } from "../../../src/api/upload-read";
import { parseUploadMetadata } from "../../../src/api/upload-metadata";
import { signedTestGet } from "../helpers/signed-request";
import { publicApiResponse } from "../helpers/public-api-response";

const metadata = {
  upload_ref: `upload:sha256:${"a".repeat(64)}`, project_ref: "project:alpha",
  creator_ref: "principal:owner", description: "", byte_length: 3,
  created_at: "2026-09-09T00:00:00Z", content_hash: null, finalized_at: null
};
const upload = parseUploadMetadata(metadata)!;
const request = { ...await signedTestGet(`https://api.example.test/v1/uploads/${upload.uploadRef}`),
  uploadRef: upload.uploadRef, projectRef: upload.projectRef };
function response(extra: object = {}) {
  return vi.fn(async () => publicApiResponse(JSON.stringify({
    ...metadata, schema_id: "nmr.upload.metadata.response.v1", ...extra
  }), { status: 200, headers: { "content-type": "application/json", "cache-control": "no-store" } }));
}
describe("Upload detail read", () => {
  it("reads a pending Upload without requiring a directory page", async () => {
    expect(await runUploadRead(request, response())).toMatchObject({ status: "success", response: upload });
  });
  it("preserves finalized metadata and verbatim description", async () => {
    expect(await runUploadRead(request, response({ description: " \n😀 ",
      content_hash: `sha256:${"b".repeat(64)}`, finalized_at: "2026-09-09T01:00:00Z"
    }))).toMatchObject({ status: "success", response: { description: " \n😀 ",
      contentHash: `sha256:${"b".repeat(64)}` } });
  });
  it("reports a network failure as a failed read", async () => {
    expect(await runUploadRead(request, async () => { throw new TypeError("offline"); }))
      .toMatchObject({ status: "network-error" });
  });
  it.each([
    { project_ref: "project:other" }, { upload_ref: `upload:sha256:${"b".repeat(64)}` },
    { schema_id: "wrong" }, { unexpected: true }, { content_hash: `sha256:${"a".repeat(64)}` }
  ])("rejects uncorrelated or malformed metadata %j", async (extra) => {
    expect(await runUploadRead(request, response(extra))).toMatchObject({ status: "malformed-success" });
  });
  it("rejects a different signed target before fetching", async () => {
    const fetch = response();
    await expect(runUploadRead({ ...request,
      ...await signedTestGet(`https://api.example.test/v1/uploads/${upload.uploadRef}?extra=1`)
    }, fetch)).rejects.toThrow("selected Upload path");
    expect(fetch).not.toHaveBeenCalled();
  });
});
