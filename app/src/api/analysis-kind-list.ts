import { parseJsonWithUniqueObjectNames } from "../protocol/strict-json";

import {
  isAnalysisKindRef,
  type AnalysisKindRef
} from "./analysis-kind-ref";
import type { ApiClient } from "./client";
import {
  isPublicNonEmptyText
} from "./api-scalars";
import { isResourceRef, type ResourceRef } from "./resource-ref";
import {
  isAnalysisKindListCursorTokenOrNull,
  type AnalysisKindListCursorToken
} from "./list-cursor-token";
import { hasExactKeys, isRecord } from "../protocol/object-shape";
import {
  ANALYSIS_KIND_ITEM_KEYS,
  ANALYSIS_KIND_LIST_MAX_ITEMS,
  ANALYSIS_KIND_LIST_RESPONSE_KEYS,
  ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID,
  buildAnalysisKindListPath,
  getAnalysisKindListOperation,
  parseAnalysisKindListRequestUrl,
  type AnalysisKindListQuery
} from "./contract";
import { executeSignedJsonFetch } from "./signed-fetch-transport";
import {
  malformedSignedReadFailure,
  mapSignedReadFailure,
  type SignedReadFailure,
  type SignedReadFailureMessages
} from "./signed-read-failure";

export type { AnalysisKindListQuery } from "./contract";

export type SignedAnalysisKindListRequest = {
  method: "GET";
  url: string;
  expectedApiOrigin: string;
  headers: Record<string, string>;
  signal: AbortSignal;
};

export type AnalysisKindListItem = {
  analysisKindRef: AnalysisKindRef;
  name: string;
};

type AnalysisKindListSuccess = {
  schemaId: typeof ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID;
  projectRef: ResourceRef;
  analysisKinds: AnalysisKindListItem[];
  nextCursor: AnalysisKindListCursorToken | null;
};

export type AnalysisKindListResult =
  | { status: "success"; httpStatus: number; response: AnalysisKindListSuccess }
  | SignedReadFailure;

const FAILURE_MESSAGES = {
  malformedResponseTitle: "Malformed analysis-kind-list response",
  timeout: "Analysis-kind-list request timed out.",
  responseTooLarge: "Analysis-kind-list response exceeded the client limit.",
  networkError: "Analysis-kind-list request failed."
} satisfies SignedReadFailureMessages;

export function buildAnalysisKindListUrl(
  apiClient: ApiClient,
  query: AnalysisKindListQuery
): string {
  return apiClient.url(buildAnalysisKindListPath(query));
}

export async function runAnalysisKindList(
  request: SignedAnalysisKindListRequest,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<AnalysisKindListResult> {
  const operation = getAnalysisKindListOperation();
  const requestScope = parseAnalysisKindListRequestUrl(request.url);
  const result = await executeSignedJsonFetch(
    request,
    operation.method,
    operation.maxResponseBytes,
    fetchImpl
  );
  if (result.kind === "response") {
    return decodeAnalysisKindListSuccess(
      result.httpStatus,
      result.bodyText,
      requestScope
    );
  }
  return mapSignedReadFailure(result, FAILURE_MESSAGES);
}

function decodeAnalysisKindListSuccess(
  httpStatus: number,
  bodyText: string,
  scope: { projectRef: ResourceRef; limit: number }
): AnalysisKindListResult {
  try {
    if (httpStatus !== 200) return malformedSuccess(httpStatus);
    const value = parseJsonWithUniqueObjectNames(bodyText);
    if (
      !isRecord(value) ||
      !hasExactKeys(value, ANALYSIS_KIND_LIST_RESPONSE_KEYS) ||
      value.schema_id !== ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID ||
      !isResourceRef(value.project_ref) ||
      value.project_ref !== scope.projectRef ||
      !Array.isArray(value.analysis_kinds) ||
      value.analysis_kinds.length > ANALYSIS_KIND_LIST_MAX_ITEMS ||
      value.analysis_kinds.length > scope.limit ||
      !isAnalysisKindListCursorTokenOrNull(value.next_cursor)
    ) {
      return malformedSuccess(httpStatus);
    }
    const analysisKinds = value.analysis_kinds.map(parseAnalysisKindListItem);
    if (
      analysisKinds.some((item) => item === undefined) ||
      new Set(analysisKinds.map((item) => item?.analysisKindRef)).size !==
        analysisKinds.length
    ) {
      return malformedSuccess(httpStatus);
    }
    return {
      status: "success",
      httpStatus,
      response: {
        schemaId: ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID,
        projectRef: value.project_ref,
        analysisKinds: analysisKinds as AnalysisKindListItem[],
        nextCursor: value.next_cursor
      }
    };
  } catch {
    return malformedSuccess(httpStatus);
  }
}

function parseAnalysisKindListItem(
  value: unknown
): AnalysisKindListItem | undefined {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ANALYSIS_KIND_ITEM_KEYS) ||
    !isAnalysisKindRef(value.analysis_kind_ref) ||
    !isPublicNonEmptyText(value.name)
  ) {
    return undefined;
  }
  return { analysisKindRef: value.analysis_kind_ref, name: value.name };
}

function malformedSuccess(httpStatus: number): AnalysisKindListResult {
  return malformedSignedReadFailure(httpStatus, FAILURE_MESSAGES.malformedResponseTitle);
}
