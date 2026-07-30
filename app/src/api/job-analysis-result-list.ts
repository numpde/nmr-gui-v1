import { tryParseJsonWithUniqueObjectNames } from "../protocol/strict-json";

import type { ApiClient } from "./client";
import {
  isSafeIntegerInRange
} from "./api-scalars";
import { isResultSchemaId, type ResultSchemaId } from "./result-schema-id";
import {
  isAnalysisResultListCursorTokenOrNull,
  type AnalysisResultListCursorToken
} from "./list-cursor-token";
import {
  isAnalysisResultRef,
  type AnalysisResultRef
} from "./analysis-result-ref";
import {
  hasExactKeys,
  isRecord,
  parseUniqueArrayItems
} from "../protocol/object-shape";
import {
  ANALYSIS_RESULT_LIST_ITEM_KEYS,
  buildJobAnalysisResultListPath,
  getAnalysisResultMaxBytes,
  getJobAnalysisResultListOperation,
  JOB_ANALYSIS_RESULT_LIST_RESPONSE_KEYS,
  JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID,
  parseJobAnalysisResultListRequestUrl,
  type JobAnalysisResultListQuery
} from "./contract";
import { isPublicDateTimeString } from "./public-date-time";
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
import { isJobRef, type JobRef } from "./job-ref";
import { isProviderRef, type ProviderRef } from "./provider-ref";
import {
  isSha256Fingerprint,
  type Sha256Fingerprint
} from "./sha256-fingerprint";
import {
  isExecutionAttemptRef,
  type ExecutionAttemptRef
} from "./execution-attempt-ref";

export type { JobAnalysisResultListQuery } from "./contract";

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

export async function runJobAnalysisResultList(
  request: SignedJobAnalysisResultListRequest,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<JobAnalysisResultListResult> {
  const operation = getJobAnalysisResultListOperation();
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
  if (httpStatus !== 200) return malformedSuccess(httpStatus);
  const parsed = tryParseJsonWithUniqueObjectNames(bodyText);
  if (!parsed.ok) return malformedSuccess(httpStatus);
  const value = parsed.value;
  if (
    !isRecord(value) ||
    !hasExactKeys(value, JOB_ANALYSIS_RESULT_LIST_RESPONSE_KEYS) ||
    value.schema_id !== JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID ||
    !isJobRef(value.job_ref) ||
    value.job_ref !== scope.jobRef ||
    !Array.isArray(value.results) ||
    value.results.length > scope.limit ||
    !isAnalysisResultListCursorTokenOrNull(value.next_cursor)
  ) {
    return malformedSuccess(httpStatus);
  }
  const maxResultBytes = getAnalysisResultMaxBytes();
  const results = parseUniqueArrayItems(
    value.results,
    (item) => parseItem(item, maxResultBytes),
    (item) => item.analysisResultRef
  );
  if (results === undefined) return malformedSuccess(httpStatus);
  return Object.freeze({
    status: "success",
    httpStatus,
    response: Object.freeze({
      schemaId: JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID,
      jobRef: value.job_ref,
      results: Object.freeze(results),
      nextCursor: value.next_cursor
    })
  });
}

function parseItem(
  value: unknown,
  maxResultBytes: number
): AnalysisResultListItem | undefined {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ANALYSIS_RESULT_LIST_ITEM_KEYS) ||
    !isAnalysisResultRef(value.analysis_result_ref) ||
    !isExecutionAttemptRef(value.execution_attempt_ref) ||
    !isProviderRef(value.provider_ref) ||
    !isResultSchemaId(value.result_schema_id) ||
    !isSha256Fingerprint(value.result_fingerprint) ||
    !isSafeIntegerInRange(value.result_byte_length, 1, maxResultBytes) ||
    !isPublicDateTimeString(value.created_at)
  ) {
    return undefined;
  }
  return Object.freeze({
    analysisResultRef: value.analysis_result_ref,
    executionAttemptRef: value.execution_attempt_ref,
    providerRef: value.provider_ref,
    resultSchemaId: value.result_schema_id,
    resultFingerprint: value.result_fingerprint,
    resultByteLength: value.result_byte_length,
    createdAt: value.created_at
  });
}

function malformedSuccess(httpStatus: number): JobAnalysisResultListResult {
  return malformedSignedReadFailure(httpStatus, FAILURE_MESSAGES.malformedResponseTitle);
}
