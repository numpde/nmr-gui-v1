/** Confirms logical Upload deletion only from the API's admitted bodyless 204 response. */
import type { ApiClient } from "./client";
import type { UploadRef } from "./upload-metadata";
import { UNCONFIRMED_DELETION_STOP_RETRY_MESSAGE } from "./deletion-presentation";
import { operation } from "../generated/nmr-api/operation-uploadDelete";
import { noContentApiOperation } from "./public-operation-contract";
import { executeSignedNoContentFetch, type SignedDeleteRequest } from "./signed-fetch-transport";
import { isVerifiedMutationRejection, isVerifiedProblemResponse, problemResponseSummary, problemResponseEvidence, type ProblemResponseEvidence } from "./problem-response";

export const UPLOAD_DELETION_UNCONFIRMED_MESSAGE = "Upload deletion is unconfirmed. The API may have deleted it.";

const deletion = noContentApiOperation(operation);
export const UPLOAD_DELETION_OPERATION = deletion;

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
  const explanation = result.kind === "timeout" ? "The request timed out."
    : result.kind === "network-error" ? "The network request failed."
    : result.kind === "problem" ? problemResponseSummary(result) : undefined;
  if (result.kind === "problem" && isVerifiedMutationRejection(result, status => [400, 401, 403, 409].includes(status))) {
    return { status: "rejected", httpStatus: result.httpStatus, evidence: problemResponseEvidence(result),
      // Source: the DELETE contract and ProjectPurgeInProgress prohibit further changes to this Project.
      ...(result.problem.code === "project_purge_in_progress" ? { retry: "blocked" as const } : {}),
      message: `Upload deletion was rejected. ${explanation}` };
  }
  const unavailableUpload = result.kind === "problem" && isVerifiedProblemResponse(result) &&
    result.httpStatus === 404 && result.problem.code === "resource_not_found";
  const message = unavailableUpload ? UNCONFIRMED_DELETION_STOP_RETRY_MESSAGE : UPLOAD_DELETION_UNCONFIRMED_MESSAGE;
  return { status: "unconfirmed",
    ...(unavailableUpload ? { retry: "blocked" as const } : {}),
    ...(result.kind === "timeout" || result.kind === "network-error" ? { transportCause: result.kind } : {}),
    ...(httpStatus === undefined ? {} : { httpStatus }),
    ...(result.kind === "problem" ? { evidence: problemResponseEvidence(result) } : {}),
    message: explanation === undefined ? message : `${message} ${explanation}` };
}
