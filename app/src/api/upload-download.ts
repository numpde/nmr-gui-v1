/** Validates API-issued attachment access; the browser retrieves bytes from the store. */
import { tryParseJsonWithUniqueObjectNames } from "../protocol/strict-json";
import { operation } from "../generated/nmr-api/operation-uploadAttachmentCapability";
import { createMutationExecutionContract, singleJsonSuccess } from "./public-operation-contract";
import { executeSignedJsonFetch, type SignedBodylessPostRequest } from "./signed-fetch-transport";
import { signedJsonMutationFailure, type SignedJsonMutationFailure } from "./signed-json-mutation-failure";
import type { UploadMetadata, UploadRef } from "./upload-metadata";
import type { ApiClient } from "./client";

const issuance = createMutationExecutionContract(operation);
const success = singleJsonSuccess(operation);
export type UploadDownloadGrant = Readonly<{
  attachmentUrl: string; capability: string;
}>;
export type UploadDownloadAccessResult =
  | Readonly<{ status: "success"; httpStatus: 200; response: UploadDownloadGrant }>
  | SignedJsonMutationFailure;

export function buildUploadDownloadUrl(api: ApiClient, ref: UploadRef): string {
  return api.url(`/v1/uploads/${ref}/attachment-capability`);
}
/** Validate the full grant against the selected Upload before exposing only the native POST inputs. */
export async function runUploadDownloadAccess(request: SignedBodylessPostRequest & Readonly<{ upload: UploadMetadata }>,
  fetchImpl: typeof fetch = globalThis.fetch): Promise<UploadDownloadAccessResult> {
  const upload = request.upload;
  const url = new URL(request.signedRequest.url);
  if (upload.contentHash === null || upload.finalizedAt === null ||
    url.pathname !== `/v1/uploads/${upload.uploadRef}/attachment-capability` || url.search !== "" || url.hash !== "") {
    throw new Error("Download access requires a finalized Upload and its exact attachment-capability path.");
  }
  const result = await executeSignedJsonFetch(request, issuance.operation, fetchImpl);
  const invalid = () => signedJsonMutationFailure(result, issuance.isDefinitiveRejectionStatus, "Download access request");
  if (result.kind !== "response" || result.httpStatus !== success.status) return invalid();
  const parsed = tryParseJsonWithUniqueObjectNames(result.bodyText);
  if (!parsed.ok || !success.validate(parsed.value)) return invalid();
  const value = parsed.value;
  if (value.upload_ref !== upload.uploadRef || value.byte_length !== upload.byteLength ||
    value.content_hash !== upload.contentHash) return invalid();
  let attachmentUrl: URL;
  try { attachmentUrl = new URL(value.attachment_url); } catch { return invalid(); }
  // Maintained edge topologies expose browser delivery on the API origin; CSP grants only that form target.
  if (attachmentUrl.origin !== request.expectedApiOrigin || attachmentUrl.pathname !== `/upload/v1/uploads/${upload.uploadRef}/attachment` || attachmentUrl.protocol !== "https:" || attachmentUrl.username !== "" || attachmentUrl.password !== "" ||
    attachmentUrl.search !== "" || attachmentUrl.hash !== "") return invalid();
  return { status: "success", httpStatus: success.status, response: {
    attachmentUrl: value.attachment_url, capability: value.capability } };
}
