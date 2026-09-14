/** Confirms logical Upload deletion only from the API's admitted bodyless 204 response. */
import type { ApiClient } from "./client";
import type { UploadRef } from "./upload-metadata";
import { isRecord } from "../protocol/object-shape";
import { requirePublicApiOperation } from "./public-contract-source";
import { admitPublicApiOperation, jsonApiOperation, operationRequiresNmrHttpSignatures } from "./public-operation-contract";
import { hasStandardNoStoreHeaders } from "./standard-json-response";
import { executeSignedNoContentFetch, type SignedDeleteRequest } from "./signed-fetch-transport";
import { isVerifiedMutationRejection, isVerifiedProblemResponse, problemResponseSummary, problemResponseEvidence, type ProblemResponseEvidence } from "./problem-response";

const path = "/v1/uploads/{upload_ref}";
const contract = requirePublicApiOperation(path, "delete");
const response = isRecord(contract.responses) ? contract.responses["204"] : undefined;
if (!operationRequiresNmrHttpSignatures(contract) || contract.requestBody !== undefined ||
  contract["x-nmr-requires-content-digest"] !== false || contract["x-nmr-max-request-body-bytes"] !== 0 ||
  contract["x-nmr-max-query-bytes"] !== 0 || !isRecord(response) || response.content !== undefined ||
  !isRecord(response.headers) || !hasStandardNoStoreHeaders(response.headers)) {
  throw new Error("Upload deletion must remain a signed, bodyless, no-store 204 operation.");
}
const { maxResponseBytes, ...operation } = jsonApiOperation("DELETE", path, admitPublicApiOperation(contract));
const deletion = { ...operation, success: { kind: "no-content" as const, httpStatus: 204 as const,
  cacheControl: "no-store" as const, maxResponseBytes } };

export type UploadDeletionResult =
  | Readonly<{ status: "committed"; httpStatus: 204 }>
  | Readonly<{ status: "rejected" | "unconfirmed"; message: string; httpStatus?: number;
      retry?: "blocked"; evidence?: ProblemResponseEvidence; transportCause?: "timeout" | "network-error" }>;

export function buildUploadDeletionUrl(api: ApiClient, ref: UploadRef): string {
  return api.url(`/v1/uploads/${ref}`);
}

export async function runUploadDeletion(request: SignedDeleteRequest & Readonly<{ uploadRef: UploadRef }>,
  fetchImpl: typeof fetch = globalThis.fetch): Promise<UploadDeletionResult> {
  const url = new URL(request.signedRequest.url);
  if (url.pathname !== `/v1/uploads/${request.uploadRef}` || url.search !== "" || url.hash !== "") {
    throw new Error("Signed Upload deletion must target the captured Upload without query parameters.");
  }
  const result = await executeSignedNoContentFetch(request, deletion, fetchImpl);
  if (result.kind === "no-content-response") return { status: "committed", httpStatus: 204 };
  const httpStatus = "httpStatus" in result ? result.httpStatus : undefined;
  const verifiedProblem = result.kind === "problem" && isVerifiedProblemResponse(result);
  const explanation = result.kind === "timeout" ? "The request timed out."
    : result.kind === "network-error" ? "The network request failed."
    : result.kind === "problem" ? problemResponseSummary(result) : undefined;
  if (result.kind === "problem" && isVerifiedMutationRejection(result, status => [400, 401, 403, 409].includes(status))) {
    return { status: "rejected", httpStatus: result.httpStatus, evidence: problemResponseEvidence(result),
      // Source: the DELETE contract and ProjectPurgeInProgress prohibit further changes to this Project.
      ...(result.problem.code === "project_purge_in_progress" ? { retry: "blocked" as const } : {}),
      message: `Upload deletion was rejected. ${explanation}` };
  }
  const message = verifiedProblem && httpStatus === 404
    ? "Deletion is unconfirmed. This Upload is missing, already deleted, or unavailable to this user."
    : "Upload deletion is unconfirmed. The API may have deleted it.";
  return { status: "unconfirmed",
    ...(result.kind === "timeout" || result.kind === "network-error" ? { transportCause: result.kind } : {}),
    ...(httpStatus === undefined ? {} : { httpStatus }),
    ...(result.kind === "problem" ? { evidence: problemResponseEvidence(result) } : {}),
    message: explanation === undefined ? message : `${message} ${explanation}` };
}
