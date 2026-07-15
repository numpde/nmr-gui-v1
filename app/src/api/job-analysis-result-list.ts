import { parseJsonWithUniqueObjectNames } from "../protocol/strict-json";

import type { ApiClient } from "./client";
import {
  isPublicNonEmptyText,
  isSafeIntegerInRange
} from "./api-scalars";
import {
  isAnalysisResultListCursorTokenOrNull,
  type AnalysisResultListCursorToken
} from "./list-cursor-token";
import {
  isAnalysisResultRef,
  type AnalysisResultRef
} from "./analysis-result-ref";
import { hasExactKeys, isRecord } from "../protocol/object-shape";
import {
  ANALYSIS_RESULT_LIST_ITEM_KEYS,
  buildJobAnalysisResultListPath,
  getAnalysisResultMaxBytes,
  getJobAnalysisResultListOperation,
  JOB_ANALYSIS_RESULT_LIST_MAX_ITEMS,
  JOB_ANALYSIS_RESULT_LIST_RESPONSE_KEYS,
  JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID,
  parseJobAnalysisResultListRequestUrl,
  type JobAnalysisResultListQuery
} from "./contract";
import { isPublicDateTimeString } from "./public-date-time";
import { executeSignedJsonFetch } from "./signed-fetch-transport";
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

export type { JobAnalysisResultListQuery } from "./contract";

export type SignedJobAnalysisResultListRequest = {
  method: "GET";
  url: string;
  expectedApiOrigin: string;
  headers: Record<string, string>;
  signal: AbortSignal;
};

export type AnalysisResultListItem = {
  analysisResultRef: AnalysisResultRef;
  providerRef: ProviderRef;
  resultSchemaId: string;
  resultFingerprint: Sha256Fingerprint;
  resultByteLength: number;
  createdAt: string;
};

type JobAnalysisResultListSuccess = {
  schemaId: typeof JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID;
  jobRef: JobRef;
  results: AnalysisResultListItem[];
  nextCursor: AnalysisResultListCursorToken | null;
};

export type JobAnalysisResultListResult =
  | {
      status: "success";
      httpStatus: number;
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
  const scope = parseJobAnalysisResultListRequestUrl(request.url);
  const result = await executeSignedJsonFetch(
    request,
    operation.method,
    operation.maxResponseBytes,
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
  try {
    if (httpStatus !== 200) return malformedSuccess(httpStatus);
    const value = parseJsonWithUniqueObjectNames(bodyText);
    if (
      !isRecord(value) ||
      !hasExactKeys(value, JOB_ANALYSIS_RESULT_LIST_RESPONSE_KEYS) ||
      value.schema_id !== JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID ||
      !isJobRef(value.job_ref) ||
      value.job_ref !== scope.jobRef ||
      !Array.isArray(value.results) ||
      value.results.length > JOB_ANALYSIS_RESULT_LIST_MAX_ITEMS ||
      value.results.length > scope.limit ||
      !isAnalysisResultListCursorTokenOrNull(value.next_cursor)
    ) {
      return malformedSuccess(httpStatus);
    }
    const maxResultBytes = getAnalysisResultMaxBytes();
    const results = value.results.map((item) =>
      parseItem(item, maxResultBytes)
    );
    if (
      results.some((item) => item === undefined) ||
      new Set(results.map((item) => item?.analysisResultRef)).size !==
        results.length
    ) {
      return malformedSuccess(httpStatus);
    }
    return {
      status: "success",
      httpStatus,
      response: {
        schemaId: JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID,
        jobRef: value.job_ref,
        results: results as AnalysisResultListItem[],
        nextCursor: value.next_cursor
      }
    };
  } catch {
    return malformedSuccess(httpStatus);
  }
}

function parseItem(
  value: unknown,
  maxResultBytes: number
): AnalysisResultListItem | undefined {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ANALYSIS_RESULT_LIST_ITEM_KEYS) ||
    !isAnalysisResultRef(value.analysis_result_ref) ||
    !isProviderRef(value.provider_ref) ||
    !isPublicNonEmptyText(value.result_schema_id) ||
    !isSha256Fingerprint(value.result_fingerprint) ||
    !isSafeIntegerInRange(value.result_byte_length, 1, maxResultBytes) ||
    !isPublicDateTimeString(value.created_at)
  ) {
    return undefined;
  }
  return {
    analysisResultRef: value.analysis_result_ref,
    providerRef: value.provider_ref,
    resultSchemaId: value.result_schema_id,
    resultFingerprint: value.result_fingerprint,
    resultByteLength: value.result_byte_length,
    createdAt: value.created_at
  };
}

function malformedSuccess(httpStatus: number): JobAnalysisResultListResult {
  return malformedSignedReadFailure(httpStatus, FAILURE_MESSAGES.malformedResponseTitle);
}
