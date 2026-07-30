import type { ApiClient } from "./client";
import {
  buildJobProviderSelectionUpdateBody,
  buildJobProviderSelectionUpdatePath,
  getJobProviderSelectionUpdateOperation,
  isDefinitiveJobProviderSelectionUpdateRejectionStatus,
  JOB_PROVIDER_SELECTION_RESPONSE_SCHEMA_ID,
  parseJobProviderSelectionUpdateBody,
  parseJobProviderSelectionUpdateRequestUrl,
  type JobProviderSelectionUpdatePath,
  type JobProviderSelectionUpdateRequestBody
} from "./contract";
import type { JobRef } from "./job-ref";
import { parseJobProviderSelectionResponse } from "./job-provider-selection-response";
import type { ProviderRef } from "./provider-ref";
import {
  problemResponseEvidence,
  type ProblemResponseEvidence
} from "./problem-response";
import {
  executeSignedJsonFetch,
  type SignedJsonPutRequest
} from "./signed-fetch-transport";

export type SignedJobProviderSelectionUpdateRequest = SignedJsonPutRequest;

export type JobProviderSelectionUpdateSuccess = Readonly<{
  schemaId: typeof JOB_PROVIDER_SELECTION_RESPONSE_SCHEMA_ID;
  jobRef: JobRef;
  providerRefs: readonly ProviderRef[];
}>;

export type JobProviderSelectionUpdateResult =
  | { status: "committed"; httpStatus: 200; response: JobProviderSelectionUpdateSuccess }
  | ({ status: "rejected"; httpStatus: number } & ProblemResponseEvidence)
  | { status: "unconfirmed"; cause: "malformed-success" | "response-too-large"; httpStatus: number; message: string }
  | { status: "unconfirmed"; cause: "network-error" | "timeout"; message: string }
  | ({ status: "unconfirmed"; cause: "problem"; httpStatus: number; message: string } & ProblemResponseEvidence);

const READ_BEFORE_REPLACING =
  "Read the current provider selection before deciding whether to replace it again.";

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
  const { jobRef } = parseJobProviderSelectionUpdateRequestUrl(
    request.signedRequest.url
  );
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
      jobRef,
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
  jobRef: JobRef,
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
      schemaId: JOB_PROVIDER_SELECTION_RESPONSE_SCHEMA_ID,
      jobRef,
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
  if (isDefinitiveJobProviderSelectionUpdateRejectionStatus(result.httpStatus)) {
    return { status: "rejected", httpStatus: result.httpStatus, ...evidence };
  }
  return {
    status: "unconfirmed",
    cause: "problem",
    httpStatus: result.httpStatus,
    ...evidence,
    message: `The API returned HTTP ${result.httpStatus}, so the provider-set replacement is unconfirmed. ${READ_BEFORE_REPLACING}`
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
    message: `The API response did not verify the requested provider set, so the replacement is unconfirmed. ${READ_BEFORE_REPLACING}`
  };
}

function unconfirmedTransport(
  cause: "network-error" | "timeout"
): JobProviderSelectionUpdateResult {
  const failure = cause === "timeout" ? "timed out" : "failed at the network boundary";
  return {
    status: "unconfirmed",
    cause,
    message: `The provider-set replacement ${failure} and is unconfirmed. ${READ_BEFORE_REPLACING}`
  };
}
