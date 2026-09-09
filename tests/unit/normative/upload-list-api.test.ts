import { describe, expect, it, vi } from "vitest";
import { runUploadList } from "../../../src/api/upload-list";
import { UPLOAD_LIST_SCHEMA_ID } from "../../../src/api/upload-contract";
import { publicApiResponse } from "../helpers/public-api-response";
import { signedTestGet } from "../helpers/signed-request";

const metadata = {
  upload_ref: `upload:sha256:${"a".repeat(64)}`,
  project_ref: "project:alpha", creator_ref: "principal:owner",
  description: "", byte_length: 3, created_at: "2026-09-09T00:00:00Z",
  content_hash: null, finalized_at: null
};
const request = await signedTestGet("https://api.example.test/v1/uploads?project_ref=project%3Aalpha&limit=1");
function fetchPage(uploads: unknown[], projectRef = metadata.project_ref) {
  return vi.fn(async () => publicApiResponse(JSON.stringify({
    schema_id: UPLOAD_LIST_SCHEMA_ID, project_ref: projectRef,
    uploads, next_cursor: null
  }), { status: 200, headers: { "content-type": "application/json", "cache-control": "no-store" } }));
}

describe("Project Upload listing", () => {
  it("accepts pending metadata with an empty description", async () => {
    expect(await runUploadList(request, fetchPage([metadata]))).toMatchObject({
      status: "success", response: { uploads: [{ description: "", contentHash: null, finalizedAt: null }] }
    });
  });

  it.each([
    ["foreign Project item", [{ ...metadata, project_ref: "project:other" }]],
    ["oversized page", [metadata, metadata]],
    ["unpaired finalization", [{ ...metadata, content_hash: `sha256:${"a".repeat(64)}` }]],
    ["unsafe byte count", [{ ...metadata, byte_length: Number.MAX_SAFE_INTEGER + 1 }]],
    ["NUL description", [{ ...metadata, description: "\0" }]]
  ])("rejects %s", async (_label, uploads) => {
    expect(await runUploadList(request, fetchPage(uploads))).toMatchObject({ status: "malformed-success" });
  });

  it("rejects a foreign Project envelope", async () => {
    expect(await runUploadList(request, fetchPage([], "project:other"))).toMatchObject({ status: "malformed-success" });
  });

  it("rejects duplicate identities within the admitted page size", async () => {
    const largerPage = await signedTestGet("https://api.example.test/v1/uploads?project_ref=project%3Aalpha&limit=2");
    expect(await runUploadList(largerPage, fetchPage([metadata, metadata]))).toMatchObject({ status: "malformed-success" });
  });

  it.each(["", "?project_ref=project%3Aalpha&project_ref=project%3Abeta", "?project_ref=project%3Aalpha&limit=101"])(
    "rejects an invalid query before sending: %s", async (query) => {
      const fetchImpl = vi.fn();
      await expect(runUploadList(await signedTestGet(`https://api.example.test/v1/uploads${query}`), fetchImpl)).rejects.toThrow();
      expect(fetchImpl).not.toHaveBeenCalled();
    }
  );
});
