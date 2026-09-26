import type { ApiClient } from "./client";
import { operation as generatedOperation } from "../generated/nmr-api/operation-jobProviderSelectionRead";
import { apiOperation, singleJsonSuccess } from "./public-operation-contract";
import { parseLiteralPathParameter } from "./literal-path-parameter";
import { isJobRef, requireJobRef, type JobRef } from "./job-ref";
import type { ProviderRef } from "./provider-ref";
import { parseJobProviderSelectionResponse } from "./job-provider-selection-response";
import {
  executeSignedJsonFetch,
  type SignedGetRequest
} from "./signed-fetch-transport";
import {
  malformedSignedReadFailure,
  mapSignedReadFailure,
  type SignedReadFailure,
  type SignedReadFailureMessages
} from "./signed-read-failure";

export type JobProviderSelectionReadPath = { jobRef: JobRef };
export const JOB_PROVIDER_SELECTION_READ_OPERATION = apiOperation(generatedOperation);
const operation = JOB_PROVIDER_SELECTION_READ_OPERATION;
const success = singleJsonSuccess(generatedOperation);
export type SignedJobProviderSelectionReadRequest = SignedGetRequest;

export type JobProviderSelectionReadSuccess = Readonly<{
  providerRefs: readonly ProviderRef[];
}>;

export type JobProviderSelectionReadResult =
  | { status: "success"; httpStatus: 200; response: JobProviderSelectionReadSuccess }
  | SignedReadFailure;

const FAILURE_MESSAGES = {
  malformedResponseTitle: "Malformed Job-provider-selection read response",
  timeout: "Job-provider-selection read request timed out.",
  responseTooLarge:
    "Job-provider-selection read response exceeded the client limit.",
  networkError: "Job-provider-selection read request failed."
} satisfies SignedReadFailureMessages;

export function buildJobProviderSelectionReadUrl(
  apiClient: ApiClient,
  path: JobProviderSelectionReadPath
): string {
  return apiClient.url(buildJobProviderSelectionReadPath(path));
}

export function buildJobProviderSelectionReadPath(path: JobProviderSelectionReadPath): `/${string}` {
  return generatedOperation.pathTemplate.replace(
    "{job_ref}", requireJobRef("Job reference", path.jobRef)
  ) as `/${string}`;
}

export function parseJobProviderSelectionReadRequestUrl(url: string): JobProviderSelectionReadPath {
  const parsed = new URL(url);
  const jobRef = parseLiteralPathParameter(
    parsed.pathname, generatedOperation.pathTemplate, "{job_ref}", isJobRef
  );
  if (parsed.search !== "" || parsed.hash !== "" || jobRef === undefined) {
    throw new Error("Signed Job-provider-selection read must contain valid literal Job path scope.");
  }
  return { jobRef };
}

export async function runJobProviderSelectionRead(
  request: SignedJobProviderSelectionReadRequest,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<JobProviderSelectionReadResult> {
  parseJobProviderSelectionReadRequestUrl(request.signedRequest.url);
  const result = await executeSignedJsonFetch(request, operation, fetchImpl);
  if (result.kind !== "response") {
    return mapSignedReadFailure(result, FAILURE_MESSAGES);
  }
  return decodeJobProviderSelectionRead(result.httpStatus, result.bodyText);
}

function decodeJobProviderSelectionRead(
  httpStatus: number,
  bodyText: string
): JobProviderSelectionReadResult {
  if (httpStatus !== success.status) return malformedSuccess(httpStatus);
  const providerRefs = parseJobProviderSelectionResponse(bodyText, success.validate);
  if (providerRefs === undefined) return malformedSuccess(httpStatus);
  return Object.freeze({
    status: "success",
    httpStatus: success.status,
    response: Object.freeze({
      providerRefs
    })
  });
}

function malformedSuccess(
  httpStatus: number
): JobProviderSelectionReadResult {
  return malformedSignedReadFailure(
    httpStatus,
    FAILURE_MESSAGES.malformedResponseTitle
  );
}
