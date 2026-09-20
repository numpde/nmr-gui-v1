import { isUploadFilename, isUploadMediaType } from "./upload-presentation";
/** Obtains a transient bearer; byte retrieval is a separate store operation. */
import { hasExactKeys, isRecord } from "../protocol/object-shape";
import { tryParseJsonWithUniqueObjectNames } from "../protocol/strict-json";
import { requirePublicApiOperation, requirePublicComponentSchemaId, requirePublicStringSchemaContract, readPublicStringShape, matchesPublicStringShape, PUBLIC_CONTRACT_SOURCE } from "./public-contract-source";
import { admitPublicApiOperation, createMutationExecutionContract, operationRequiresNmrHttpSignatures } from "./public-operation-contract";
import { isStandardJsonSuccessResponse } from "./standard-json-response";
import { executeSignedJsonFetch, type SignedBodylessPostRequest } from "./signed-fetch-transport";
import { signedJsonMutationFailure, type SignedJsonMutationFailure } from "./signed-json-mutation-failure";
import { isPublicDateTimeString } from "./public-date-time";
import type { UploadMetadata, UploadRef } from "./upload-metadata";
import type { ApiClient } from "./client";

const path = "/v1/uploads/{upload_ref}/attachment-capability";
const contract = requirePublicApiOperation(path, "post");
if (!operationRequiresNmrHttpSignatures(contract) || contract["x-nmr-requires-content-digest"] !== false ||
  contract["x-nmr-max-request-body-bytes"] !== 0 || !isRecord(contract.responses) ||
  !isStandardJsonSuccessResponse(contract.responses["200"], "UploadAttachmentCapabilityResponseV1")) {
  throw new Error("Upload download access must remain a signed, bodyless capability request.");
}
const issuance = createMutationExecutionContract("POST", path, admitPublicApiOperation(contract), path, [200]);
const schema = requirePublicComponentSchemaId("UploadAttachmentCapabilityResponseV1");
const capability = readPublicStringShape(PUBLIC_CONTRACT_SOURCE.getSchema("UploadAttachmentCapability"), "Upload download capability");

const storeUrl = requirePublicStringSchemaContract("UploadAttachmentURL");
export type UploadDownloadGrant = Readonly<{
  uploadRef: UploadRef; attachmentUrl: string; capability: string; byteLength: number; contentHash: string; filename: string; mediaType: string;
}>;
export type UploadDownloadAccessResult =
  | Readonly<{ status: "success"; httpStatus: 200; response: UploadDownloadGrant }>
  | SignedJsonMutationFailure;

export function buildUploadDownloadUrl(api: ApiClient, ref: UploadRef): string {
  return api.url(`/v1/uploads/${ref}/attachment-capability`);
}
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
  if (result.kind !== "response" || result.httpStatus !== 200) return invalid();
  const parsed = tryParseJsonWithUniqueObjectNames(result.bodyText);
  if (!parsed.ok || !isRecord(parsed.value)) return invalid();
  const value = parsed.value;
  if (!hasExactKeys(value, ["schema_id", "upload_ref", "method", "attachment_url", "byte_length", "content_hash", "capability", "expires_at", "filename", "media_type"]) ||
    value.schema_id !== schema || value.upload_ref !== upload.uploadRef || value.method !== "POST" ||
    !isUploadFilename(value.filename) || !isUploadMediaType(value.media_type) ||
    value.byte_length !== upload.byteLength || value.content_hash !== upload.contentHash ||
    !matchesPublicStringShape(value.capability, capability) || !storeUrl.matches(value.attachment_url) || !isPublicDateTimeString(value.expires_at)) return invalid();
  let attachmentUrl: URL;
  try { attachmentUrl = new URL(value.attachment_url); } catch { return invalid(); }
  // Maintained edge topologies expose browser delivery on the API origin; CSP grants only that form target.
  if (attachmentUrl.origin !== request.expectedApiOrigin || attachmentUrl.pathname !== `/upload/v1/uploads/${upload.uploadRef}/attachment` || attachmentUrl.protocol !== "https:" || attachmentUrl.username !== "" || attachmentUrl.password !== "" ||
    attachmentUrl.search !== "" || attachmentUrl.hash !== "") return invalid();
  return { status: "success", httpStatus: 200, response: { uploadRef: upload.uploadRef,
    attachmentUrl: value.attachment_url, capability: value.capability, byteLength: upload.byteLength, contentHash: upload.contentHash, filename: value.filename, mediaType: value.media_type } };
}
