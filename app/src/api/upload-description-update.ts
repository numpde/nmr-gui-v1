/** Replaces descriptive metadata; an uncertain response requires observation before a new edit. */
import { isRecord, hasExactKeys } from "../protocol/object-shape";
import { tryParseJsonWithUniqueObjectNames } from "../protocol/strict-json";
import { requirePublicApiOperation } from "./public-contract-source";
import { admitPublicApiOperation, createMutationExecutionContract, operationRequiresNmrHttpSignatures } from "./public-operation-contract";
import { isStandardJsonSuccessResponse } from "./standard-json-response";
import { executeSignedJsonFetch, type SignedPatchRequest } from "./signed-fetch-transport";
import { signedJsonMutationFailure, type SignedJsonMutationFailure } from "./signed-json-mutation-failure";
import { isUploadDescription, parseUploadMetadataResponse, type UploadMetadata } from "./upload-metadata";

const path = "/v1/uploads/{upload_ref}";
const contract = requirePublicApiOperation(path, "patch");
if (!operationRequiresNmrHttpSignatures(contract) || contract["x-nmr-requires-content-digest"] !== true ||
  !isRecord(contract.responses) || !isStandardJsonSuccessResponse(contract.responses["200"], "UploadMetadataResponseV1")) {
  throw new Error("Upload description updates must remain signed JSON replacements returning Upload metadata.");
}
const update = createMutationExecutionContract("PATCH", path, admitPublicApiOperation(contract), path, [200]);
export type UploadDescriptionUpdateResult =
  | Readonly<{ status: "success"; httpStatus: 200; response: UploadMetadata }>
  | SignedJsonMutationFailure;

export async function runUploadDescriptionUpdate(request: SignedPatchRequest & Readonly<{
  upload: UploadMetadata;
}>, fetchImpl: typeof fetch = globalThis.fetch): Promise<UploadDescriptionUpdateResult> {
  const upload = request.upload;
  const url = new URL(request.signedRequest.url);
  const body = tryParseJsonWithUniqueObjectNames(request.signedRequest.body);
  if (url.pathname !== `/v1/uploads/${upload.uploadRef}` || url.search !== "" || url.hash !== "" ||
    !body.ok || !isRecord(body.value) || !hasExactKeys(body.value, ["description"]) ||
    !isUploadDescription(body.value.description)) {
    throw new Error("Saving an Upload description requires its exact path and a valid complete description.");
  }
  const description = body.value.description;
  const result = await executeSignedJsonFetch(request, update.operation, fetchImpl);
  const invalid = () => signedJsonMutationFailure(result, update.isDefinitiveRejectionStatus, "Upload description update");
  if (result.kind !== "response" || result.httpStatus !== 200) return invalid();
  const parsed = tryParseJsonWithUniqueObjectNames(result.bodyText);
  const observed = parsed.ok ? parseUploadMetadataResponse(parsed.value) : undefined;
  if (observed === undefined || observed.uploadRef !== upload.uploadRef || observed.projectRef !== upload.projectRef ||
    observed.creatorRef !== upload.creatorRef || observed.createdAt !== upload.createdAt ||
    observed.byteLength !== upload.byteLength || observed.description !== description ||
    (upload.finalizedAt !== null && (observed.finalizedAt !== upload.finalizedAt || observed.contentHash !== upload.contentHash))) return invalid();
  return { status: "success", httpStatus: 200, response: observed };
}
