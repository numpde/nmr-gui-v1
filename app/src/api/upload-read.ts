/** Reads one Project-owned Upload independently of directory pagination. */
import type { ApiClient } from "./client";
import type { ProjectRef } from "./project-ref";
import { tryParseJsonWithUniqueObjectNames } from "../protocol/strict-json";
import { operation as generatedOperation } from "../generated/nmr-api/operation-uploadMetadataRead";
import { apiOperation, singleJsonSuccess } from "./public-operation-contract";
import { executeSignedJsonFetch, type SignedGetRequest } from "./signed-fetch-transport";
import { mapSignedReadFailure, malformedSignedReadFailure, type SignedReadFailure } from "./signed-read-failure";
import { parseUploadMetadataResponse, type UploadMetadata, type UploadRef } from "./upload-metadata";

const operation = apiOperation(generatedOperation);
const success = singleJsonSuccess(generatedOperation);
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
  const upload = parsed.ok ? parseUploadMetadataResponse(parsed.value, success.validate) : undefined;
  if (result.httpStatus !== success.status || upload === undefined || upload.uploadRef !== uploadRef ||
    upload.projectRef !== projectRef) {
    return malformedSignedReadFailure(result.httpStatus, messages.malformedResponseTitle);
  }
  return { status: "success", httpStatus: success.status, response: upload };
}
