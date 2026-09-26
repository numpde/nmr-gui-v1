import type { ApiClient } from "./client";
import { parseJsonWithUniqueObjectNames } from "../protocol/strict-json";
import { utf8ByteLength } from "../protocol/unicode";
import { operation as generatedOperation } from "../generated/nmr-api/operation-jobProviderSelectionUpdate";
import { createMutationExecutionContract, singleJsonSuccess } from "./public-operation-contract";
import { parseLiteralPathParameter } from "./literal-path-parameter";
import {
  canonicalJobProviderSelection,
  parseJobProviderSelectionResponse
} from "./job-provider-selection-response";
import type { ProviderRef } from "./provider-ref";
import { isJobRef, requireJobRef, type JobRef } from "./job-ref";
import {
  isVerifiedMutationRejection,
  problemResponseEvidence,
  type ProblemResponseEvidence
} from "./problem-response";
import {
  executeSignedJsonFetch,
  type SignedJsonPutRequest
} from "./signed-fetch-transport";

const execution = createMutationExecutionContract(generatedOperation);
export const JOB_PROVIDER_SELECTION_UPDATE_OPERATION = execution.operation;
export const isDefinitiveJobProviderSelectionUpdateRejectionStatus =
  execution.isDefinitiveRejectionStatus;
const operation = JOB_PROVIDER_SELECTION_UPDATE_OPERATION;
const success = singleJsonSuccess(generatedOperation);
export type JobProviderSelectionUpdatePath = { jobRef: JobRef };
export type JobProviderSelectionUpdateRequestBody = Readonly<{
  providerRefs: readonly ProviderRef[];
}>;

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

export function buildJobProviderSelectionUpdatePath(
  input: JobProviderSelectionUpdatePath
): `/${string}` {
  return generatedOperation.pathTemplate.replace(
    "{job_ref}", requireJobRef("Job-provider-selection update", input.jobRef)
  ) as `/${string}`;
}

export function parseJobProviderSelectionUpdateRequestUrl(
  url: string
): JobProviderSelectionUpdatePath {
  const parsed = new URL(url);
  const jobRef = parseLiteralPathParameter(
    parsed.pathname, generatedOperation.pathTemplate, "{job_ref}", isJobRef
  );
  if (jobRef === undefined || parsed.search !== "" || parsed.hash !== "") {
    throw new Error("Signed Job-provider-selection request must target its exact contract route.");
  }
  return { jobRef };
}

export function buildJobProviderSelectionUpdateBody(
  body: JobProviderSelectionUpdateRequestBody
): string {
  const providerRefs = canonicalJobProviderSelection(body.providerRefs);
  const bodyText = JSON.stringify({ provider_refs: providerRefs });
  requireBodyBudget(bodyText, "Unsigned");
  return bodyText;
}

export function parseJobProviderSelectionUpdateBody(
  bodyText: string
): JobProviderSelectionUpdateRequestBody {
  requireBodyBudget(bodyText, "Signed");
  const value = parseJsonWithUniqueObjectNames(bodyText);
  if (!generatedOperation.request.validate(value)) {
    throw new Error("Signed Job-provider-selection update body must match its request schema.");
  }
  const providerRefs = canonicalJobProviderSelection(value.provider_refs);
  if (!value.provider_refs.every((item, index) => item === providerRefs[index])) {
    throw new Error("Signed Job-provider-selection update body must use sorted provider refs.");
  }
  return Object.freeze({ providerRefs });
}

function requireBodyBudget(bodyText: string, source: "Signed" | "Unsigned"): void {
  if (utf8ByteLength(bodyText) > generatedOperation.maxRequestBodyBytes) {
    throw new Error(`${source} Job-provider-selection update body exceeds its contract budget.`);
  }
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
    operation,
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
  if (httpStatus !== success.status) return unconfirmedResponse(httpStatus, "malformed-success");
  const observed = parseJobProviderSelectionResponse(bodyText, success.validate);
  if (observed === undefined || !sameProviderSet(observed, intended)) {
    return unconfirmedResponse(httpStatus, "malformed-success");
  }
  return Object.freeze({
    status: "committed",
    httpStatus: success.status,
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
  if (isVerifiedMutationRejection(result, execution.isDefinitiveRejectionStatus)) {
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
