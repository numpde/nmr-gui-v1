import { tryParseJsonWithUniqueObjectNames } from "../protocol/strict-json";

import type { ApiClient } from "./client";
import type { ResultSchemaId } from "./result-schema-id";
import {
  isAnalysisResultListCursorToken,
  type AnalysisResultListCursorToken
} from "./list-cursor-token";
import type { AnalysisResultRef } from "./analysis-result-ref";
import { operation as generatedOperation } from "../generated/nmr-api/operation-jobAnalysisResultList";
import { apiOperation, singleJsonSuccess } from "./public-operation-contract";
import { buildListRequestPath, parseListRequestUrl } from "./public-list-query";
import { parseLiteralPathParameter } from "./literal-path-parameter";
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
import { isJobRef, requireJobRef, type JobRef } from "./job-ref";
import type { ProviderRef } from "./provider-ref";
import type { Sha256Fingerprint } from "./sha256-fingerprint";
import type { ExecutionAttemptRef } from "./execution-attempt-ref";

export type JobAnalysisResultListQuery = {
  jobRef: JobRef;
  limit?: number;
  cursor?: AnalysisResultListCursorToken;
};
export type ParsedJobAnalysisResultListRequest = Readonly<{
  jobRef: JobRef;
  limit: number;
  cursor?: AnalysisResultListCursorToken;
}>;
export const JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID = generatedOperation.responseSchemaId;
export const JOB_ANALYSIS_RESULT_LIST_DEFAULT_LIMIT = generatedOperation.pagination.defaultLimit;
export const JOB_ANALYSIS_RESULT_LIST_MAX_ITEMS = generatedOperation.pagination.maximumLimit;
export const JOB_ANALYSIS_RESULT_LIST_OPERATION = apiOperation(generatedOperation);
const operation = JOB_ANALYSIS_RESULT_LIST_OPERATION;
const generatedSuccess = singleJsonSuccess(generatedOperation);

export type SignedJobAnalysisResultListRequest = SignedGetRequest;

export type AnalysisResultListItem = Readonly<{
  analysisResultRef: AnalysisResultRef;
  executionAttemptRef: ExecutionAttemptRef;
  providerRef: ProviderRef;
  resultSchemaId: ResultSchemaId;
  resultFingerprint: Sha256Fingerprint;
  resultByteLength: number;
  createdAt: string;
}>;

type JobAnalysisResultListSuccess = {
  schemaId: typeof JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID;
  jobRef: JobRef;
  results: readonly AnalysisResultListItem[];
  nextCursor: AnalysisResultListCursorToken | null;
};

export type JobAnalysisResultListResult =
  | {
      status: "success";
      httpStatus: 200;
      response: JobAnalysisResultListSuccess;
    }
  | SignedReadFailure;

const FAILURE_MESSAGES = {
  malformedResponseTitle: "Malformed job-analysis-result-list response",
  timeout: "Job-analysis-result-list request timed out.",
  responseTooLarge:
    "Job-analysis-result-list response exceeded the client limit.",
  networkError: "Job-analysis-result-list request failed."
} satisfies SignedReadFailureMessages;

export function buildJobAnalysisResultListUrl(
  apiClient: ApiClient,
  query: JobAnalysisResultListQuery
): string {
  return apiClient.url(buildJobAnalysisResultListPath(query));
}

export function buildJobAnalysisResultListPath(
  query: JobAnalysisResultListQuery
): `/${string}` {
  const path = generatedOperation.pathTemplate.replace(
    "{job_ref}", requireJobRef("Job reference", query.jobRef)
  );
  return buildListRequestPath({
    path,
    limit: query.limit,
    cursor: query.cursor,
    maximumLimit: JOB_ANALYSIS_RESULT_LIST_MAX_ITEMS,
    maxQueryBytes: generatedOperation.maxQueryBytes,
    isCursor: isAnalysisResultListCursorToken,
    label: "Job-analysis-result-list"
  });
}

export function parseJobAnalysisResultListRequestUrl(
  url: string
): ParsedJobAnalysisResultListRequest {
  const parsedUrl = new URL(url);
  const jobRef = parseLiteralPathParameter(
    parsedUrl.pathname, generatedOperation.pathTemplate, "{job_ref}", isJobRef
  );
  if (jobRef === undefined) {
    throw new Error("Signed Job-analysis-result-list request must contain one valid literal job_ref path scope.");
  }
  const parsed = parseListRequestUrl(url, {
    expectedPath: parsedUrl.pathname,
    operation: generatedOperation,
    allowedNames: ["limit", "cursor"],
    defaultLimit: JOB_ANALYSIS_RESULT_LIST_DEFAULT_LIMIT,
    maxItems: JOB_ANALYSIS_RESULT_LIST_MAX_ITEMS,
    isCursor: isAnalysisResultListCursorToken,
    label: "Job-analysis-result-list"
  });
  return { jobRef, ...parsed.pagination };
}

export async function runJobAnalysisResultList(
  request: SignedJobAnalysisResultListRequest,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<JobAnalysisResultListResult> {
  const scope = parseJobAnalysisResultListRequestUrl(request.signedRequest.url);
  const result = await executeSignedJsonFetch(
    request,
    operation,
    fetchImpl
  );
  if (result.kind === "response") {
    return decodeSuccess(result.httpStatus, result.bodyText, scope);
  }
  return mapSignedReadFailure(result, FAILURE_MESSAGES);
}

function decodeSuccess(
  httpStatus: number,
  bodyText: string,
  scope: { jobRef: JobRef; limit: number }
): JobAnalysisResultListResult {
  if (httpStatus !== generatedSuccess.status) return malformedSuccess(httpStatus);
  const parsed = tryParseJsonWithUniqueObjectNames(bodyText);
  if (!parsed.ok) return malformedSuccess(httpStatus);
  const value = parsed.value;
  if (
    !generatedSuccess.validate(value) ||
    value.job_ref !== scope.jobRef ||
    value.results.length > scope.limit
  ) {
    return malformedSuccess(httpStatus);
  }
  const results = value.results.map((item) => Object.freeze({
    analysisResultRef: item.analysis_result_ref as AnalysisResultRef,
    executionAttemptRef: item.execution_attempt_ref as ExecutionAttemptRef,
    providerRef: item.provider_ref as ProviderRef,
    resultSchemaId: item.result_schema_id as ResultSchemaId,
    resultFingerprint: item.result_fingerprint as Sha256Fingerprint,
    resultByteLength: item.result_byte_length,
    createdAt: item.created_at
  }));
  if (new Set(results.map((item) => item.analysisResultRef)).size !== results.length) {
    return malformedSuccess(httpStatus);
  }
  return Object.freeze({
    status: "success",
    httpStatus,
    response: Object.freeze({
      schemaId: JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID,
      jobRef: scope.jobRef,
      results: Object.freeze(results),
      nextCursor: value.next_cursor as AnalysisResultListCursorToken | null
    })
  });
}

function malformedSuccess(httpStatus: number): JobAnalysisResultListResult {
  return malformedSignedReadFailure(httpStatus, FAILURE_MESSAGES.malformedResponseTitle);
}
