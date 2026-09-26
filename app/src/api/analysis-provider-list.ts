import { tryParseJsonWithUniqueObjectNames } from "../protocol/strict-json";

import type { ApiClient } from "./client";
import { isAnalysisKindRef, type AnalysisKindRef } from "./analysis-kind-ref";
import { isProjectRef, type ProjectRef } from "./project-ref";
import {
  isAnalysisProviderListCursorToken,
  type AnalysisProviderListCursorToken
} from "./list-cursor-token";
import { encodeQueryComponent } from "../protocol/query-component";
import {
  type ProviderDirectoryDescription,
  type ProviderDirectoryDisplayName,
  type ProviderOfferingDescription
} from "./provider-directory-text";
import type { ProviderRef } from "./provider-ref";
import { operation as generatedOperation } from "../generated/nmr-api/operation-analysisProviderList";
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

export type AnalysisProviderListQuery = {
  projectRef: ProjectRef;
  analysisKindRef: AnalysisKindRef;
  limit?: number;
  cursor?: AnalysisProviderListCursorToken;
};
export const ANALYSIS_PROVIDER_LIST_RESPONSE_SCHEMA_ID = generatedOperation.responseSchemaId;
export const ANALYSIS_PROVIDER_LIST_DEFAULT_LIMIT = generatedOperation.pagination.defaultLimit;
export const ANALYSIS_PROVIDER_LIST_MAX_ITEMS = generatedOperation.pagination.maximumLimit;
export const ANALYSIS_PROVIDER_LIST_OPERATION = apiOperation(generatedOperation);
const operation = ANALYSIS_PROVIDER_LIST_OPERATION;
const generatedSuccess = singleJsonSuccess(generatedOperation);
export type SignedAnalysisProviderListRequest = SignedGetRequest;

export type AnalysisProviderListItem = Readonly<{
  providerRef: ProviderRef;
  displayName: ProviderDirectoryDisplayName;
  providerDescription: ProviderDirectoryDescription;
  offeringDescription: ProviderOfferingDescription;
  lastHelloAt: string;
}>;

type AnalysisProviderListSuccess = Readonly<{
  providers: readonly AnalysisProviderListItem[];
  nextCursor: AnalysisProviderListCursorToken | null;
}>;

export type AnalysisProviderListResult =
  | { status: "success"; httpStatus: 200; response: AnalysisProviderListSuccess }
  | SignedReadFailure;

const FAILURE_MESSAGES = {
  malformedResponseTitle: "Malformed analysis-provider-list response",
  timeout: "Analysis-provider-list request timed out.",
  responseTooLarge: "Analysis-provider-list response exceeded the client limit.",
  networkError: "Analysis-provider-list request failed."
} satisfies SignedReadFailureMessages;

export function buildAnalysisProviderListUrl(
  apiClient: ApiClient,
  query: AnalysisProviderListQuery
): string {
  return apiClient.url(buildAnalysisProviderListPath(query));
}

export function buildAnalysisProviderListPath(query: AnalysisProviderListQuery): `/${string}` {
  if (!isProjectRef(query.projectRef) || !isAnalysisKindRef(query.analysisKindRef)) {
    throw new Error("Project and analysis-kind references are required for provider discovery.");
  }
  return buildListRequestPath({
    path: generatedOperation.pathTemplate,
    leadingQueryParts: [
      `project_ref=${encodeQueryComponent(query.projectRef)}`,
      `analysis_kind_ref=${encodeQueryComponent(query.analysisKindRef)}`
    ],
    limit: query.limit,
    cursor: query.cursor,
    maximumLimit: ANALYSIS_PROVIDER_LIST_MAX_ITEMS,
    maxQueryBytes: generatedOperation.maxQueryBytes,
    isCursor: isAnalysisProviderListCursorToken,
    label: "Analysis-provider-list"
  });
}

export function parseAnalysisProviderListRequestUrl(url: string): {
  projectRef: ProjectRef;
  analysisKindRef: AnalysisKindRef;
  limit: number;
  cursor?: AnalysisProviderListCursorToken;
} {
  const parsed = parseListRequestUrl(url, {
    expectedPath: generatedOperation.pathTemplate,
    operation: generatedOperation,
    allowedNames: ["project_ref", "analysis_kind_ref", "limit", "cursor"],
    defaultLimit: ANALYSIS_PROVIDER_LIST_DEFAULT_LIMIT,
    maxItems: ANALYSIS_PROVIDER_LIST_MAX_ITEMS,
    isCursor: isAnalysisProviderListCursorToken,
    label: "Analysis-provider-list"
  });
  const projectRef = requireSingleQueryValue(parsed.url, "project_ref", isProjectRef);
  const analysisKindRef = requireSingleQueryValue(parsed.url, "analysis_kind_ref", isAnalysisKindRef);
  return { projectRef, analysisKindRef, ...parsed.pagination };
}

function requireSingleQueryValue<Value extends string>(
  url: URL,
  name: string,
  accepts: (value: unknown) => value is Value
): Value {
  const values = url.searchParams.getAll(name);
  if (values.length !== 1 || !accepts(values[0])) {
    throw new Error("Signed provider discovery must contain valid Project and analysis-kind references.");
  }
  return values[0];
}

export async function runAnalysisProviderList(
  request: SignedAnalysisProviderListRequest,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<AnalysisProviderListResult> {
  const { limit } = parseAnalysisProviderListRequestUrl(request.signedRequest.url);
  const result = await executeSignedJsonFetch(request, operation, fetchImpl);
  if (result.kind !== "response") {
    return mapSignedReadFailure(result, FAILURE_MESSAGES);
  }
  return decodeAnalysisProviderListSuccess(
    result.httpStatus,
    result.bodyText,
    limit
  );
}

function decodeAnalysisProviderListSuccess(
  httpStatus: number,
  bodyText: string,
  limit: number
): AnalysisProviderListResult {
  if (httpStatus !== generatedSuccess.status) return malformedSuccess(httpStatus);
  const parsed = tryParseJsonWithUniqueObjectNames(bodyText);
  if (!parsed.ok || !generatedSuccess.validate(parsed.value) ||
    parsed.value.providers.length > limit) {
    return malformedSuccess(httpStatus);
  }
  const providers = parsed.value.providers.map((value) => Object.freeze({
    providerRef: value.provider_ref as ProviderRef,
    displayName: value.display_name as ProviderDirectoryDisplayName,
    providerDescription: value.provider_description as ProviderDirectoryDescription,
    offeringDescription: value.offering_description as ProviderOfferingDescription,
    lastHelloAt: value.last_hello_at
  }));
  if (new Set(providers.map((item) => item.providerRef)).size !== providers.length) {
    return malformedSuccess(httpStatus);
  }
  return providerListSuccess(
    providers,
    parsed.value.next_cursor as AnalysisProviderListCursorToken | null
  );
}

function providerListSuccess(
  providers: AnalysisProviderListItem[],
  nextCursor: AnalysisProviderListCursorToken | null
): AnalysisProviderListResult {
  return Object.freeze({
    status: "success",
    httpStatus: 200,
    response: Object.freeze({
      providers: Object.freeze(providers),
      nextCursor
    })
  });
}

function malformedSuccess(httpStatus: number): AnalysisProviderListResult {
  return malformedSignedReadFailure(
    httpStatus,
    FAILURE_MESSAGES.malformedResponseTitle
  );
}
