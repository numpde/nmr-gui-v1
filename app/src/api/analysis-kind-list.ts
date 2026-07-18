import { tryParseJsonWithUniqueObjectNames } from "../protocol/strict-json";

import {
  isAnalysisKindRef,
  type AnalysisKindRef
} from "./analysis-kind-ref";
import type { ApiClient } from "./client";
import {
  isAnalysisKindName,
  type AnalysisKindName
} from "./analysis-kind-name";
import { isProjectRef, type ProjectRef } from "./project-ref";
import {
  isAnalysisKindListCursorTokenOrNull,
  type AnalysisKindListCursorToken
} from "./list-cursor-token";
import {
  hasExactKeys,
  isRecord,
  parseUniqueArrayItems
} from "../protocol/object-shape";
import {
  ANALYSIS_KIND_ITEM_KEYS,
  ANALYSIS_KIND_LIST_RESPONSE_KEYS,
  ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID,
  buildAnalysisKindListPath,
  getAnalysisKindListOperation,
  parseAnalysisKindListRequestUrl,
  type AnalysisKindListQuery
} from "./contract";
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

export type { AnalysisKindListQuery } from "./contract";

export type SignedAnalysisKindListRequest = SignedGetRequest;

export type AnalysisKindListItem = Readonly<{
  analysisKindRef: AnalysisKindRef;
  name: AnalysisKindName;
}>;

type AnalysisKindListSuccess = {
  schemaId: typeof ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID;
  projectRef: ProjectRef;
  analysisKinds: readonly AnalysisKindListItem[];
  nextCursor: AnalysisKindListCursorToken | null;
};

export type AnalysisKindListResult =
  | { status: "success"; httpStatus: 200; response: AnalysisKindListSuccess }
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
  const requestScope = parseAnalysisKindListRequestUrl(request.signedRequest.url);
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
  scope: { projectRef: ProjectRef; limit: number }
): AnalysisKindListResult {
  if (httpStatus !== 200) return malformedSuccess(httpStatus);
  const parsed = tryParseJsonWithUniqueObjectNames(bodyText);
  if (!parsed.ok) return malformedSuccess(httpStatus);
  const value = parsed.value;
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ANALYSIS_KIND_LIST_RESPONSE_KEYS) ||
    value.schema_id !== ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID ||
    !isProjectRef(value.project_ref) ||
    value.project_ref !== scope.projectRef ||
    !Array.isArray(value.analysis_kinds) ||
    value.analysis_kinds.length > scope.limit ||
    !isAnalysisKindListCursorTokenOrNull(value.next_cursor)
  ) {
    return malformedSuccess(httpStatus);
  }
  const analysisKinds = parseUniqueArrayItems(
    value.analysis_kinds,
    parseAnalysisKindListItem,
    (item) => item.analysisKindRef
  );
  if (analysisKinds === undefined) return malformedSuccess(httpStatus);
  return Object.freeze({
    status: "success",
    httpStatus,
    response: Object.freeze({
      schemaId: ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID,
      projectRef: value.project_ref,
      analysisKinds: Object.freeze(analysisKinds),
      nextCursor: value.next_cursor
    })
  });
}

function parseAnalysisKindListItem(
  value: unknown
): AnalysisKindListItem | undefined {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ANALYSIS_KIND_ITEM_KEYS) ||
    !isAnalysisKindRef(value.analysis_kind_ref) ||
    !isAnalysisKindName(value.name)
  ) {
    return undefined;
  }
  return Object.freeze({
    analysisKindRef: value.analysis_kind_ref,
    name: value.name
  });
}

function malformedSuccess(httpStatus: number): AnalysisKindListResult {
  return malformedSignedReadFailure(httpStatus, FAILURE_MESSAGES.malformedResponseTitle);
}
