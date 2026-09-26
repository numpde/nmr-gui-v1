/** Replaces descriptive metadata; an uncertain response requires observation before a new edit. */
import { tryParseJsonWithUniqueObjectNames } from "../protocol/strict-json";
import { operation } from "../generated/nmr-api/operation-uploadDescriptionUpdate";
import { createMutationExecutionContract, singleJsonSuccess } from "./public-operation-contract";
import { executeSignedJsonFetch, type SignedPatchRequest } from "./signed-fetch-transport";
import { signedJsonMutationFailure, type SignedJsonMutationFailure } from "./signed-json-mutation-failure";
import { parseUploadMetadataResponse, type UploadMetadata } from "./upload-metadata";

const update = createMutationExecutionContract(operation);
const success = singleJsonSuccess(operation);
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
    !body.ok || !operation.request.validate(body.value)) {
    throw new Error("Saving an Upload description requires its exact path and a valid complete description.");
  }
  const description = body.value.description;
  const result = await executeSignedJsonFetch(request, update.operation, fetchImpl);
  const invalid = () => signedJsonMutationFailure(result, update.isDefinitiveRejectionStatus, "Upload description update");
  if (result.kind !== "response" || result.httpStatus !== success.status) return invalid();
  const parsed = tryParseJsonWithUniqueObjectNames(result.bodyText);
  const observed = parsed.ok ? parseUploadMetadataResponse(parsed.value, success.validate) : undefined;
  if (observed === undefined || observed.uploadRef !== upload.uploadRef || observed.projectRef !== upload.projectRef ||
    observed.creatorRef !== upload.creatorRef || observed.createdAt !== upload.createdAt ||
    observed.byteLength !== upload.byteLength || observed.description !== description ||
    (upload.finalizedAt !== null && (observed.finalizedAt !== upload.finalizedAt || observed.contentHash !== upload.contentHash))) return invalid();
  return { status: "success", httpStatus: success.status, response: observed };
}
