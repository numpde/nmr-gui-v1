import { tryParseJsonWithUniqueObjectNames } from "../protocol/strict-json";

import type { AnalysisKindRef } from "./analysis-kind-ref";
import type { ApiClient } from "./client";
import type { AnalysisKindName } from "./analysis-kind-name";
import { isProjectRef, type ProjectRef } from "./project-ref";
import {
  isAnalysisKindListCursorToken,
  type AnalysisKindListCursorToken
} from "./list-cursor-token";
import { encodeQueryComponent } from "../protocol/query-component";
import { operation as generatedOperation } from "../generated/nmr-api/operation-analysisKindList";
import { apiOperation, singleJsonSuccess } from "./public-operation-contract";
import { buildListRequestPath, parseListRequestUrl } from "./public-list-query";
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

export type AnalysisKindListQuery = {
  projectRef: ProjectRef;
  limit?: number;
  cursor?: AnalysisKindListCursorToken;
};

export const ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID = generatedOperation.responseSchemaId;
export const ANALYSIS_KIND_LIST_DEFAULT_LIMIT = generatedOperation.pagination.defaultLimit;
export const ANALYSIS_KIND_LIST_MAX_ITEMS = generatedOperation.pagination.maximumLimit;
export const ANALYSIS_KIND_LIST_OPERATION = apiOperation(generatedOperation);
const operation = ANALYSIS_KIND_LIST_OPERATION;
const generatedSuccess = singleJsonSuccess(generatedOperation);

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

export function buildAnalysisKindListPath(query: AnalysisKindListQuery): `/${string}` {
  if (!isProjectRef(query.projectRef)) {
    throw new Error("Project reference is required for the analysis-kind-list query.");
  }
  return buildListRequestPath({
    path: generatedOperation.pathTemplate,
    leadingQueryParts: [`project_ref=${encodeQueryComponent(query.projectRef)}`],
    limit: query.limit,
    cursor: query.cursor,
    maximumLimit: ANALYSIS_KIND_LIST_MAX_ITEMS,
    maxQueryBytes: generatedOperation.maxQueryBytes,
    isCursor: isAnalysisKindListCursorToken,
    label: "Analysis-kind-list"
  });
}

export function parseAnalysisKindListRequestUrl(url: string): {
  projectRef: ProjectRef;
  limit: number;
  cursor?: AnalysisKindListCursorToken;
} {
  const parsed = parseListRequestUrl(url, {
    expectedPath: generatedOperation.pathTemplate,
    operation: generatedOperation,
    allowedNames: ["project_ref", "limit", "cursor"],
    defaultLimit: ANALYSIS_KIND_LIST_DEFAULT_LIMIT,
    maxItems: ANALYSIS_KIND_LIST_MAX_ITEMS,
    isCursor: isAnalysisKindListCursorToken,
    label: "Analysis-kind-list"
  });
  const projectRefs = parsed.url.searchParams.getAll("project_ref");
  const projectRef = projectRefs[0];
  if (projectRefs.length !== 1 || !isProjectRef(projectRef)) {
    throw new Error("Signed AnalysisKind-list request must contain one valid project_ref.");
  }
  return { projectRef, ...parsed.pagination };
}

export async function runAnalysisKindList(
  request: SignedAnalysisKindListRequest,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<AnalysisKindListResult> {
  const requestScope = parseAnalysisKindListRequestUrl(request.signedRequest.url);
  const result = await executeSignedJsonFetch(
    request,
    operation,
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
  if (httpStatus !== generatedSuccess.status) return malformedSuccess(httpStatus);
  const parsed = tryParseJsonWithUniqueObjectNames(bodyText);
  if (!parsed.ok) return malformedSuccess(httpStatus);
  const value = parsed.value;
  if (
    !generatedSuccess.validate(value) ||
    value.project_ref !== scope.projectRef ||
    value.analysis_kinds.length > scope.limit
  ) {
    return malformedSuccess(httpStatus);
  }
  const analysisKinds = value.analysis_kinds.map((item) => Object.freeze({
    analysisKindRef: item.analysis_kind_ref as AnalysisKindRef,
    name: item.name as AnalysisKindName
  }));
  if (new Set(analysisKinds.map((item) => item.analysisKindRef)).size !== analysisKinds.length) {
    return malformedSuccess(httpStatus);
  }
  return Object.freeze({
    status: "success",
    httpStatus,
    response: Object.freeze({
      schemaId: ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID,
      projectRef: scope.projectRef,
      analysisKinds: Object.freeze(analysisKinds),
      nextCursor: value.next_cursor as AnalysisKindListCursorToken | null
    })
  });
}

function malformedSuccess(httpStatus: number): AnalysisKindListResult {
  return malformedSignedReadFailure(httpStatus, FAILURE_MESSAGES.malformedResponseTitle);
}
