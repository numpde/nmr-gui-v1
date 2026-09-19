/** Reads one Project-owned Upload independently of directory pagination. */
import type { ApiClient } from "./client";
import type { ProjectRef } from "./project-ref";
import { isRecord } from "../protocol/object-shape";
import { tryParseJsonWithUniqueObjectNames } from "../protocol/strict-json";
import { requirePublicApiOperation } from "./public-contract-source";
import { admitPublicApiOperation, jsonApiOperation, operationRequiresNmrHttpSignatures } from "./public-operation-contract";
import { isStandardJsonSuccessResponse } from "./standard-json-response";
import { executeSignedJsonFetch, type SignedGetRequest } from "./signed-fetch-transport";
import { mapSignedReadFailure, malformedSignedReadFailure, type SignedReadFailure } from "./signed-read-failure";
import { parseUploadMetadataResponse, type UploadMetadata, type UploadRef } from "./upload-metadata";

const path = "/v1/uploads/{upload_ref}";
const contract = requirePublicApiOperation(path, "get");
if (!operationRequiresNmrHttpSignatures(contract) || contract["x-nmr-requires-content-digest"] !== false ||
  contract["x-nmr-max-request-body-bytes"] !== 0 || !isRecord(contract.responses) ||
  !isStandardJsonSuccessResponse(contract.responses["200"], "UploadMetadataResponseV1")) {
  throw new Error("Upload details must remain a signed, bodyless metadata read.");
}
const operation = jsonApiOperation("GET", path, admitPublicApiOperation(contract));
const messages = {
  malformedResponseTitle: "The Upload details could not be verified.",
  timeout: "Loading Upload details timed out. Refresh details to try again.",
  responseTooLarge: "The Upload details exceeded the response limit.",
  networkError: "Loading Upload details failed. Refresh details to try again."
};
export type UploadReadResult =
  | Readonly<{ status: "success"; httpStatus: 200; response: UploadMetadata }>
  | SignedReadFailure;

export function buildUploadReadUrl(api: ApiClient, ref: UploadRef): string {
  return api.url(`/v1/uploads/${ref}`);
}

export async function runUploadRead(request: SignedGetRequest & Readonly<{
  uploadRef: UploadRef; projectRef: ProjectRef;
}>, fetchImpl: typeof fetch = globalThis.fetch): Promise<UploadReadResult> {
  const { uploadRef, projectRef } = request;
  const url = new URL(request.signedRequest.url);
  if (url.pathname !== `/v1/uploads/${uploadRef}` || url.search !== "" || url.hash !== "") {
    throw new Error("Reading Upload details requires the selected Upload path without query parameters.");
  }
  const result = await executeSignedJsonFetch(request, operation, fetchImpl);
  if (result.kind !== "response") return mapSignedReadFailure(result, messages);
  const parsed = tryParseJsonWithUniqueObjectNames(result.bodyText);
  const upload = parsed.ok ? parseUploadMetadataResponse(parsed.value) : undefined;
  if (result.httpStatus !== 200 || upload === undefined || upload.uploadRef !== uploadRef ||
    upload.projectRef !== projectRef) {
    return malformedSignedReadFailure(result.httpStatus, messages.malformedResponseTitle);
  }
  return { status: "success", httpStatus: 200, response: upload };
}
