import type { ApiClient } from "./client";
import {
  buildJobProviderSelectionUpdateBody,
  buildJobProviderSelectionUpdatePath,
  getJobProviderSelectionUpdateOperation,
  isDefinitiveJobProviderSelectionUpdateRejectionStatus,
  parseJobProviderSelectionUpdateBody,
  parseJobProviderSelectionUpdateRequestUrl,
  type JobProviderSelectionUpdatePath,
  type JobProviderSelectionUpdateRequestBody
} from "./contract";
import { parseJobProviderSelectionResponse } from "./job-provider-selection-response";
import type { ProviderRef } from "./provider-ref";
import {
  isVerifiedMutationRejection,
  problemResponseEvidence,
  type ProblemResponseEvidence
} from "./problem-response";
import {
  executeSignedJsonFetch,
  type SignedJsonPutRequest
} from "./signed-fetch-transport";

export type SignedJobProviderSelectionUpdateRequest = SignedJsonPutRequest;

export type JobProviderSelectionUpdateSuccess = Readonly<{
  providerRefs: readonly ProviderRef[];
}>;

export type JobProviderSelectionUpdateResult =
  | { status: "committed"; httpStatus: 200; response: JobProviderSelectionUpdateSuccess }
  | ({ status: "rejected"; httpStatus: number } & ProblemResponseEvidence)
  | { status: "unconfirmed"; cause: "malformed-success" | "response-too-large"; httpStatus: number; message: string }
  | { status: "unconfirmed"; cause: "network-error" | "timeout"; message: string }
  | ({ status: "unconfirmed"; cause: "problem"; httpStatus: number; message: string } & ProblemResponseEvidence);

const LOAD_BEFORE_CHANGING =
  "Load the current provider selection before making another change.";

export function buildJobProviderSelectionUpdateUrl(
  apiClient: ApiClient,
  path: JobProviderSelectionUpdatePath
): string {
  return apiClient.url(buildJobProviderSelectionUpdatePath(path));
}

export function buildUnsignedJobProviderSelectionUpdateBody(
  body: JobProviderSelectionUpdateRequestBody
): string {
  return buildJobProviderSelectionUpdateBody(body);
}

export async function runJobProviderSelectionUpdate(
  request: SignedJobProviderSelectionUpdateRequest,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<JobProviderSelectionUpdateResult> {
  parseJobProviderSelectionUpdateRequestUrl(request.signedRequest.url);
  const intended = parseJobProviderSelectionUpdateBody(
    request.signedRequest.body
  ).providerRefs;
  const result = await executeSignedJsonFetch(
    request,
    getJobProviderSelectionUpdateOperation(),
    fetchImpl
  );
  if (result.kind === "response") {
    return decodeCommittedSelection(
      result.httpStatus,
      result.bodyText,
      intended
    );
  }
  if (result.kind === "problem") return problemOutcome(result);
  if (result.kind === "response-too-large") {
    return unconfirmedResponse(result.httpStatus, "response-too-large");
  }
  if (result.kind === "malformed-response") {
    return unconfirmedResponse(result.httpStatus, "malformed-success");
  }
  return unconfirmedTransport(result.kind);
}

function decodeCommittedSelection(
  httpStatus: number,
  bodyText: string,
  intended: readonly ProviderRef[]
): JobProviderSelectionUpdateResult {
  if (httpStatus !== 200) return unconfirmedResponse(httpStatus, "malformed-success");
  const observed = parseJobProviderSelectionResponse(bodyText);
  if (observed === undefined || !sameProviderSet(observed, intended)) {
    return unconfirmedResponse(httpStatus, "malformed-success");
  }
  return Object.freeze({
    status: "committed",
    httpStatus: 200,
    response: Object.freeze({
      providerRefs: intended
    })
  });
}

function sameProviderSet(
  observed: readonly ProviderRef[],
  intended: readonly ProviderRef[]
): boolean {
  const observedSet = new Set(observed);
  return observedSet.size === intended.length &&
    intended.every((providerRef) => observedSet.has(providerRef));
}

function problemOutcome(
  result: Extract<Awaited<ReturnType<typeof executeSignedJsonFetch>>, { kind: "problem" }>
): JobProviderSelectionUpdateResult {
  const evidence = problemResponseEvidence(result);
  if (isVerifiedMutationRejection(result, isDefinitiveJobProviderSelectionUpdateRejectionStatus)) {
    return { status: "rejected", httpStatus: result.httpStatus, ...evidence };
  }
  return {
    status: "unconfirmed",
    cause: "problem",
    httpStatus: result.httpStatus,
    ...evidence,
    message: `The update was sent, but the API returned HTTP ${result.httpStatus} without confirming the provider selection. The provider selection may already have changed. ${LOAD_BEFORE_CHANGING}`
  };
}

function unconfirmedResponse(
  httpStatus: number,
  cause: "malformed-success" | "response-too-large"
): JobProviderSelectionUpdateResult {
  return {
    status: "unconfirmed",
    cause,
    httpStatus,
    message: `The update was sent, but the response did not confirm the requested provider selection. The provider selection may already have changed. ${LOAD_BEFORE_CHANGING}`
  };
}

function unconfirmedTransport(
  cause: "network-error" | "timeout"
): JobProviderSelectionUpdateResult {
  const failure = cause === "timeout"
    ? "no response was received before the timeout"
    : "the connection failed before a response was received";
  return {
    status: "unconfirmed",
    cause,
    message: `The API may have received the update, but ${failure}. The provider selection may already have changed. ${LOAD_BEFORE_CHANGING}`
  };
}
