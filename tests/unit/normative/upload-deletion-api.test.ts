import { UPLOAD_DELETION_OPERATION } from "../../../src/api/upload-deletion";
import { expect, it, vi } from "vitest";
import { SIGNED_FETCH_TIMEOUT_MS } from "../../../src/api/signed-fetch-transport";
import { developerSnapshotFromSignedJsonMutation } from "../../../src/features/workspace/developer-request-evidence";
import { createApiClient } from "../../../src/api/client";
import { buildUploadDeletionUrl, runUploadDeletion } from "../../../src/api/upload-deletion";
import { isUploadRef } from "../../../src/api/upload-metadata";
import { importClientSigningJson } from "../../../src/auth/client-signing-credential";
import { buildRfc9421SigningMaterial, signRfc9421SigningMaterial } from "../../../src/auth/rfc9421-signing";
import { createSignedRequestPreparer } from "../../../src/features/workspace/signed-request-preparation";
import { CLIENT_SIGNING_JSON } from "../helpers/client-signing-credential";
import { publicApiResponse } from "../helpers/public-api-response";
import { publicProblemResponse } from "../helpers/public-problem-response";

const credential = await importClientSigningJson(CLIENT_SIGNING_JSON);
const api = createApiClient({ nmrApiOrigin: "https://api.example.test" });
const preparer = createSignedRequestPreparer({ buildSigningMaterial: buildRfc9421SigningMaterial, signSigningMaterial: signRfc9421SigningMaterial });
const ref = `upload:sha256:${"a".repeat(64)}`;
if (!isUploadRef(ref)) throw new Error("Invalid test reference.");
const request = { uploadRef: ref, expectedApiOrigin: api.origin, signal: new AbortController().signal,
  signedRequest: await preparer.delete({ credential, expectedApiOrigin: api.origin, url: buildUploadDeletionUrl(api, ref) }) };
function problem(status: 404 | 409 | 503) {
  return publicProblemResponse(UPLOAD_DELETION_OPERATION, status, {
    ...(status === 503 ? { type: "urn:nmr-api:problem:service-unavailable" } : {}),
    ...(status === 409 ? { code: "upload_linked_to_job", detail: "This request did not delete the Upload because it is linked to an Open, Closed, or Cancelled Job. Before retrying, remove its links from Open or Closed Jobs, or delete the linked Jobs. Cancelled Jobs must be deleted because their links cannot be changed. Only make these changes if you intend their effects." } : {}),
    instance: `/v1/uploads/${ref}`, requestId: "delete-test"
  });
}

it("sends an exact bodyless signed DELETE and accepts only the admitted 204", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => publicApiResponse(null, { status: 204, headers: { "cache-control": "no-store" } }));
  expect(await runUploadDeletion(request, fetch)).toEqual({ status: "committed", httpStatus: 204 });
  const [url, init] = fetch.mock.calls[0]!;
  expect(url).toBe(`${api.origin}/v1/uploads/${ref}`);
  expect(init?.method).toBe("DELETE");
  expect(init?.body).toBeUndefined();
  expect(new Headers(init?.headers).has("content-type")).toBe(false);
  expect(new Headers(init?.headers).has("content-digest")).toBe(false);
});

it.each([
  () => publicApiResponse(null, { status: 204 }),
  () => new Response(null, { status: 204, headers: { "cache-control": "no-store" } }),
  () => publicApiResponse(null, { status: 204, headers: { "cache-control": "no-store", "content-type": "application/json" } }),
  () => publicApiResponse("{}", { status: 200, headers: { "cache-control": "no-store", "content-type": "application/json" } })
])("keeps malformed success unconfirmed", async response => {
  expect(await runUploadDeletion(request, vi.fn(async () => response()))).toMatchObject({ status: "unconfirmed" });
});

it("explains verified attachment conflicts without pretending to detach Jobs", async () => {
  const result = await runUploadDeletion(request, vi.fn(async () => problem(409)));
  expect(result).toMatchObject({ status: "rejected", httpStatus: 409 });
  if (result.status === "committed") throw new Error("Unexpected deletion.");
  const body = await problem(409).json();
  expect(result.message).toContain(body.detail);
});

it("blocks retries for missing or inaccessible Uploads without confirming deletion", async () => {
  const fetch = vi.fn(async () => problem(404));
  const result = await runUploadDeletion(request, fetch);
  expect(result).toMatchObject({ status: "unconfirmed", httpStatus: 404, retry: "blocked" });
  if (result.status !== "unconfirmed") throw new Error("Expected unconfirmed deletion.");
  expect(result.message).toContain("can’t confirm whether deletion succeeded");
  expect(result.message).toContain("may already be deleted or unavailable");
  expect(result.message).toContain("Stop retrying this deletion.");
  expect(fetch).toHaveBeenCalledOnce();
});

it.each([404, 409])("does not infer an Upload condition from an unverified HTTP %s", async status => {
  const result = await runUploadDeletion(request, vi.fn(async () => new Response("proxy error", { status })));
  expect(result).toMatchObject({ status: "unconfirmed" });
  if (result.status === "committed") throw new Error("Unexpected deletion.");
  expect(result.message).not.toMatch(/attached|missing|unavailable to this user/);
  expect(result).not.toHaveProperty("retry");
});

it("preserves uncertainty and the verified disclosed cause without status-based guesses", async () => {
  expect(await runUploadDeletion(request, vi.fn(async () => { throw new TypeError("network failed"); })))
    .toMatchObject({ status: "unconfirmed", transportCause: "network-error", message: expect.stringContaining("network request failed") });
  const response = problem(503);
  const body = await response.clone().json();
  expect(await runUploadDeletion(request, vi.fn(async () => response)))
    .toMatchObject({ status: "unconfirmed", message: expect.stringContaining(`${body.title}: ${body.detail}`) });
  expect(await runUploadDeletion(request, vi.fn(async () => new Response("proxy error", { status: 503 }))))
    .toMatchObject({ status: "unconfirmed", message: "Upload deletion is unconfirmed. The API may have deleted it." });
});


it("keeps a response timeout distinct from a client defect in retained diagnostics", async () => {
  vi.useFakeTimers();
  try {
    const pending = runUploadDeletion(request, vi.fn(() => new Promise<Response>(() => undefined)));
    await vi.advanceTimersByTimeAsync(SIGNED_FETCH_TIMEOUT_MS);
    const result = await pending;
    expect(result).toMatchObject({ status: "unconfirmed", transportCause: "timeout", message: expect.stringContaining("timed out") });
    if (result.status === "committed") throw new Error("Unexpected deletion.");
    expect(developerSnapshotFromSignedJsonMutation(result, []).outcome).toMatchObject({ kind: "transport", cause: "timeout" });
  } finally {
    vi.useRealTimers();
  }
});


it.each([true, false])("preserves the Project purge cause and blocks retry only with verified evidence %s", async verified => {
  const detail = "Permanent removal of this Project has started, so it no longer accepts changes. This request did not start the removal or save the requested changes. Retrying cannot stop removal or restore the Project. Use another Project you have access to. If removal is unexpected, contact the server administrator.";
  const response = publicProblemResponse(UPLOAD_DELETION_OPERATION, 409,
    { code: "project_purge_in_progress", detail });
  if (!verified) response.headers.delete("cache-control");
  const result = await runUploadDeletion(request, vi.fn(async () => response));
  expect(result.status).toBe(verified ? "rejected" : "unconfirmed");
  if (result.status === "committed") throw new Error("Unexpected deletion.");
  expect(result.message).toContain(detail);
  expect(result.message).not.toContain("Cancelled Jobs");
  expect(result).toMatchObject(verified ? { retry: "blocked" } : { status: "unconfirmed" });
  if (!verified) expect(result.message).toContain("Unverified response explanation:");
});
