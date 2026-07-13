import type { ApiProblem } from "../problem/problem-response";

import type { ApiClient } from "./client";
import { isAuthStatus, isLikelyClockSkew } from "./api-problem-classification";
import {
  isAnalysisResultListCursorToken,
  isAnalysisResultListCursorTokenOrNull,
  isAnalysisResultRef,
  isPublicNonEmptyText,
  isResourceRef,
  isSha256Fingerprint
} from "./api-scalars";
import { hasExactKeys, isRecord } from "./api-response-shape";
import {
  ANALYSIS_RESULT_LIST_ITEM_KEYS,
  buildJobAnalysisResultListPath,
  JOB_ANALYSIS_RESULT_LIST_DEFAULT_LIMIT,
  JOB_ANALYSIS_RESULT_LIST_MAX_ITEMS,
  JOB_ANALYSIS_RESULT_LIST_RESPONSE_KEYS,
  JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID,
  type JobAnalysisResultListQuery
} from "./contract";
import { isPublicDateTimeString } from "./public-date-time";
import { executeSignedFetch } from "./signed-fetch-transport";

export type { JobAnalysisResultListQuery } from "./contract";

export type SignedJobAnalysisResultListRequest = {
  method: "GET";
  url: string;
  headers: Record<string, string>;
  signal: AbortSignal;
};

export type AnalysisResultListItem = {
  analysisResultRef: string;
  providerRef: string;
  resultSchemaId: string;
  resultFingerprint: string;
  resultByteLength: number;
  createdAt: string;
};

export type JobAnalysisResultListSuccess = {
  schemaId: typeof JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID;
  jobRef: string;
  results: AnalysisResultListItem[];
  nextCursor: string | null;
};

export type JobAnalysisResultListResult =
  | {
      status: "success";
      httpStatus: number;
      response: JobAnalysisResultListSuccess;
    }
  | { status: "auth-failure"; httpStatus: number; problem: ApiProblem }
  | { status: "clock-skew"; httpStatus: number; problem: ApiProblem }
  | { status: "problem"; httpStatus: number; problem: ApiProblem }
  | { status: "malformed-success"; httpStatus: number; problem: ApiProblem }
  | { status: "timeout"; message: string }
  | { status: "response-too-large"; httpStatus: number; message: string }
  | { status: "network-error"; message: string };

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
  const scope = listScopeFromSignedRequest(request.url);
  const result = await executeSignedFetch(request, fetchImpl);
  if (result.kind === "response") {
    return decodeSuccess(result.httpStatus, result.bodyText, scope);
  }
  if (result.kind === "malformed-response") {
    return malformedSuccess(result.httpStatus);
  }
  if (result.kind === "timeout") {
    return {
      status: "timeout",
      message: "Job-analysis-result-list request timed out."
    };
  }
  if (result.kind === "response-too-large") {
    return {
      status: "response-too-large",
      httpStatus: result.httpStatus,
      message: "Job-analysis-result-list response exceeded the client limit."
    };
  }
  if (result.kind === "problem") {
    const { httpStatus, problem } = result;
    if (isAuthStatus(httpStatus) && isLikelyClockSkew(problem)) {
      return { status: "clock-skew", httpStatus, problem };
    }
    if (isAuthStatus(httpStatus)) {
      return { status: "auth-failure", httpStatus, problem };
    }
    return { status: "problem", httpStatus, problem };
  }
  return {
    status: "network-error",
    message: "Job-analysis-result-list request failed."
  };
}

type SignedListScope = { jobRef: string; limit: number };

function listScopeFromSignedRequest(url: string): SignedListScope {
  const parsed = new URL(url);
  const match = /^\/v1\/jobs\/([^/]+)\/analysis-results$/.exec(
    parsed.pathname
  );
  const jobRef = literalPathSegment(match?.[1]);
  if (!isResourceRef(jobRef) || parsed.hash !== "") {
    throw new Error(
      "Signed Job-analysis-result-list request must contain one valid job_ref path scope."
    );
  }
  for (const name of parsed.searchParams.keys()) {
    if (name !== "limit" && name !== "cursor") {
      throw new Error(
        "Signed Job-analysis-result-list request contains an unsupported query field."
      );
    }
  }
  const limits = parsed.searchParams.getAll("limit");
  const cursors = parsed.searchParams.getAll("cursor");
  if (limits.length > 1 || cursors.length > 1) {
    throw new Error(
      "Signed Job-analysis-result-list request must not duplicate query fields."
    );
  }
  if (cursors.length === 1 && !isAnalysisResultListCursorToken(cursors[0])) {
    throw new Error(
      "Signed Job-analysis-result-list request has an invalid cursor."
    );
  }
  const limit =
    limits.length === 0
      ? JOB_ANALYSIS_RESULT_LIST_DEFAULT_LIMIT
      : parseSignedLimit(limits[0]!);
  return { jobRef, limit };
}

function parseSignedLimit(value: string): number {
  if (!/^[1-9][0-9]*$/.test(value)) {
    throw new Error(
      "Signed Job-analysis-result-list request has an invalid limit."
    );
  }
  const limit = Number(value);
  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > JOB_ANALYSIS_RESULT_LIST_MAX_ITEMS
  ) {
    throw new Error(
      "Signed Job-analysis-result-list request has an invalid limit."
    );
  }
  return limit;
}

function literalPathSegment(value: string | undefined): string | undefined {
  return value === undefined || value.includes("%") ? undefined : value;
}

function decodeSuccess(
  httpStatus: number,
  bodyText: string,
  scope: SignedListScope
): JobAnalysisResultListResult {
  try {
    if (httpStatus !== 200) return malformedSuccess(httpStatus);
    const value: unknown = JSON.parse(bodyText);
    if (
      !isRecord(value) ||
      !hasExactKeys(value, JOB_ANALYSIS_RESULT_LIST_RESPONSE_KEYS) ||
      value.schema_id !== JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID ||
      !isResourceRef(value.job_ref) ||
      value.job_ref !== scope.jobRef ||
      !Array.isArray(value.results) ||
      value.results.length > JOB_ANALYSIS_RESULT_LIST_MAX_ITEMS ||
      value.results.length > scope.limit ||
      !isAnalysisResultListCursorTokenOrNull(value.next_cursor)
    ) {
      return malformedSuccess(httpStatus);
    }
    const results = value.results.map(parseItem);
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

function parseItem(value: unknown): AnalysisResultListItem | undefined {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ANALYSIS_RESULT_LIST_ITEM_KEYS) ||
    !isAnalysisResultRef(value.analysis_result_ref) ||
    !isResourceRef(value.provider_ref) ||
    !isPublicNonEmptyText(value.result_schema_id) ||
    !isSha256Fingerprint(value.result_fingerprint) ||
    !Number.isSafeInteger(value.result_byte_length) ||
    (value.result_byte_length as number) < 1 ||
    !isPublicDateTimeString(value.created_at)
  ) {
    return undefined;
  }
  return {
    analysisResultRef: value.analysis_result_ref,
    providerRef: value.provider_ref,
    resultSchemaId: value.result_schema_id,
    resultFingerprint: value.result_fingerprint,
    resultByteLength: value.result_byte_length as number,
    createdAt: value.created_at
  };
}

function malformedSuccess(httpStatus: number): JobAnalysisResultListResult {
  return {
    status: "malformed-success",
    httpStatus,
    problem: {
      status: httpStatus,
      title: "Malformed job-analysis-result-list response"
    }
  };
}
