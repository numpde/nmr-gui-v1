import { parseJsonWithUniqueObjectNames } from "../protocol/strict-json";

import type { ApiClient } from "./client";
import {
  isAnalysisKindListCursorToken,
  isAnalysisKindListCursorTokenOrNull,
  isPublicNonEmptyText,
  isResourceRef
} from "./api-scalars";
import { hasExactKeys, isRecord } from "./api-response-shape";
import {
  ANALYSIS_KIND_ITEM_KEYS,
  ANALYSIS_KIND_LIST_DEFAULT_LIMIT,
  ANALYSIS_KIND_LIST_MAX_ITEMS,
  ANALYSIS_KIND_LIST_RESPONSE_KEYS,
  ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID,
  buildAnalysisKindListPath,
  getAnalysisKindListOperation,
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
  headers: Record<string, string>;
  signal: AbortSignal;
};

export type AnalysisKindListItem = { analysisKindRef: string; name: string };

type AnalysisKindListSuccess = {
  schemaId: typeof ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID;
  projectRef: string;
  analysisKinds: AnalysisKindListItem[];
  nextCursor: string | null;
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
  const requestScope = listScopeFromSignedRequest(request.url);
  const result = await executeSignedJsonFetch(request, fetchImpl);
  if (result.kind === "response") {
    return decodeAnalysisKindListSuccess(
      result.httpStatus,
      result.bodyText,
      requestScope
    );
  }
  return mapSignedReadFailure(result, FAILURE_MESSAGES);
}

type SignedListScope = { projectRef: string; limit: number };

function listScopeFromSignedRequest(url: string): SignedListScope {
  const parsed = new URL(url);
  if (
    parsed.pathname !== getAnalysisKindListOperation().pathTemplate ||
    parsed.hash !== ""
  ) {
    throw new Error(
      "Signed AnalysisKind-list request must target the AnalysisKind-list route."
    );
  }
  for (const name of parsed.searchParams.keys()) {
    if (name !== "project_ref" && name !== "limit" && name !== "cursor") {
      throw new Error(
        "Signed AnalysisKind-list request contains an unsupported query field."
      );
    }
  }
  const projectRefs = parsed.searchParams.getAll("project_ref");
  const limits = parsed.searchParams.getAll("limit");
  const cursors = parsed.searchParams.getAll("cursor");
  const projectRef = projectRefs[0];
  if (projectRefs.length !== 1 || !isResourceRef(projectRef)) {
    throw new Error(
      "Signed AnalysisKind-list request must contain one valid project_ref."
    );
  }
  if (limits.length > 1 || cursors.length > 1) {
    throw new Error(
      "Signed AnalysisKind-list request must not duplicate query fields."
    );
  }
  if (cursors.length === 1 && !isAnalysisKindListCursorToken(cursors[0])) {
    throw new Error("Signed AnalysisKind-list request has an invalid cursor.");
  }
  return {
    projectRef,
    limit:
      limits.length === 0
        ? ANALYSIS_KIND_LIST_DEFAULT_LIMIT
        : parseSignedLimit(limits[0]!)
  };
}

function parseSignedLimit(value: string): number {
  if (!/^[1-9][0-9]*$/.test(value)) {
    throw new Error("Signed AnalysisKind-list request has an invalid limit.");
  }
  const limit = Number(value);
  if (!Number.isInteger(limit) || limit > ANALYSIS_KIND_LIST_MAX_ITEMS) {
    throw new Error("Signed AnalysisKind-list request has an invalid limit.");
  }
  return limit;
}

function decodeAnalysisKindListSuccess(
  httpStatus: number,
  bodyText: string,
  scope: SignedListScope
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
    !isPublicNonEmptyText(value.analysis_kind_ref) ||
    !isPublicNonEmptyText(value.name)
  ) {
    return undefined;
  }
  return { analysisKindRef: value.analysis_kind_ref, name: value.name };
}

function malformedSuccess(httpStatus: number): AnalysisKindListResult {
  return malformedSignedReadFailure(httpStatus, FAILURE_MESSAGES.malformedResponseTitle);
}
