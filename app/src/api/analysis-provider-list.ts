import { tryParseJsonWithUniqueObjectNames } from "../protocol/strict-json";

import type { ApiClient } from "./client";
import {
  ANALYSIS_PROVIDER_ITEM_KEYS,
  ANALYSIS_PROVIDER_LIST_RESPONSE_KEYS,
  ANALYSIS_PROVIDER_LIST_RESPONSE_SCHEMA_ID,
  buildAnalysisProviderListPath,
  getAnalysisProviderListOperation,
  parseAnalysisProviderListRequestUrl,
  type AnalysisProviderListQuery
} from "./contract";
import {
  isAnalysisProviderListCursorTokenOrNull,
  type AnalysisProviderListCursorToken
} from "./list-cursor-token";
import {
  hasExactKeys,
  isRecord,
  parseUniqueArrayItems
} from "../protocol/object-shape";
import {
  isProviderDirectoryDescription,
  isProviderDirectoryDisplayName,
  isProviderOfferingDescription,
  type ProviderDirectoryDescription,
  type ProviderDirectoryDisplayName,
  type ProviderOfferingDescription
} from "./provider-directory-text";
import { isProviderRef, type ProviderRef } from "./provider-ref";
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

export type { AnalysisProviderListQuery } from "./contract";
export type SignedAnalysisProviderListRequest = SignedGetRequest;

export type AnalysisProviderListItem = Readonly<{
  providerRef: ProviderRef;
  displayName: ProviderDirectoryDisplayName;
  providerDescription: ProviderDirectoryDescription;
  offeringDescription: ProviderOfferingDescription;
  lastHelloAt: string;
}>;

type AnalysisProviderListSuccess = Readonly<{
  schemaId: typeof ANALYSIS_PROVIDER_LIST_RESPONSE_SCHEMA_ID;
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

export async function runAnalysisProviderList(
  request: SignedAnalysisProviderListRequest,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<AnalysisProviderListResult> {
  const operation = getAnalysisProviderListOperation();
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
  if (httpStatus !== 200) return malformedSuccess(httpStatus);
  const parsed = tryParseJsonWithUniqueObjectNames(bodyText);
  if (!parsed.ok || !isAnalysisProviderListEnvelope(parsed.value, limit)) {
    return malformedSuccess(httpStatus);
  }
  const providers = parseUniqueArrayItems(
    parsed.value.providers,
    parseAnalysisProviderListItem,
    (item) => item.providerRef
  );
  if (providers === undefined) return malformedSuccess(httpStatus);
  return providerListSuccess(providers, parsed.value.next_cursor);
}

function isAnalysisProviderListEnvelope(
  value: unknown,
  limit: number
): value is Record<string, unknown> & {
  providers: unknown[];
  next_cursor: AnalysisProviderListCursorToken | null;
} {
  return isRecord(value) &&
    hasExactKeys(value, ANALYSIS_PROVIDER_LIST_RESPONSE_KEYS) &&
    value.schema_id === ANALYSIS_PROVIDER_LIST_RESPONSE_SCHEMA_ID &&
    Array.isArray(value.providers) &&
    value.providers.length <= limit &&
    isAnalysisProviderListCursorTokenOrNull(value.next_cursor);
}

function parseAnalysisProviderListItem(
  value: unknown
): AnalysisProviderListItem | undefined {
  if (!isProviderListItem(value)) return undefined;
  return Object.freeze({
    providerRef: value.provider_ref,
    displayName: value.display_name,
    providerDescription: value.provider_description,
    offeringDescription: value.offering_description,
    lastHelloAt: value.last_hello_at
  });
}

type ProviderListWireItem = {
  provider_ref: ProviderRef;
  display_name: ProviderDirectoryDisplayName;
  provider_description: ProviderDirectoryDescription;
  offering_description: ProviderOfferingDescription;
  last_hello_at: string;
};

function isProviderListItem(value: unknown): value is ProviderListWireItem {
  return isRecord(value) &&
    hasExactKeys(value, ANALYSIS_PROVIDER_ITEM_KEYS) &&
    isProviderRef(value.provider_ref) &&
    isProviderDirectoryDisplayName(value.display_name) &&
    isProviderDirectoryDescription(value.provider_description) &&
    isProviderOfferingDescription(value.offering_description) &&
    isPublicDateTimeString(value.last_hello_at);
}

function providerListSuccess(
  providers: AnalysisProviderListItem[],
  nextCursor: AnalysisProviderListCursorToken | null
): AnalysisProviderListResult {
  return Object.freeze({
    status: "success",
    httpStatus: 200,
    response: Object.freeze({
      schemaId: ANALYSIS_PROVIDER_LIST_RESPONSE_SCHEMA_ID,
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
