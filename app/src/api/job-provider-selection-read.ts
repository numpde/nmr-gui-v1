import { tryParseJsonWithUniqueObjectNames } from "../protocol/strict-json";

import type { ApiClient } from "./client";
import {
  buildJobProviderSelectionReadPath,
  getJobProviderSelectionReadOperation,
  JOB_PROVIDER_SELECTION_MAX_ITEMS,
  JOB_PROVIDER_SELECTION_RESPONSE_KEYS,
  JOB_PROVIDER_SELECTION_RESPONSE_SCHEMA_ID,
  parseJobProviderSelectionReadRequestUrl,
  type JobProviderSelectionReadPath
} from "./contract";
import { hasExactKeys, isRecord, parseUniqueArrayItems } from "../protocol/object-shape";
import type { JobRef } from "./job-ref";
import { isProviderRef, type ProviderRef } from "./provider-ref";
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

export type { JobProviderSelectionReadPath } from "./contract";
export type SignedJobProviderSelectionReadRequest = SignedGetRequest;

export type JobProviderSelectionReadSuccess = Readonly<{
  schemaId: typeof JOB_PROVIDER_SELECTION_RESPONSE_SCHEMA_ID;
  jobRef: JobRef;
  providerRefs: readonly ProviderRef[];
}>;

export type JobProviderSelectionReadResult =
  | { status: "success"; httpStatus: 200; response: JobProviderSelectionReadSuccess }
  | SignedReadFailure;

const FAILURE_MESSAGES = {
  malformedResponseTitle: "Malformed Job-provider-selection read response",
  timeout: "Job-provider-selection read request timed out.",
  responseTooLarge:
    "Job-provider-selection read response exceeded the client limit.",
  networkError: "Job-provider-selection read request failed."
} satisfies SignedReadFailureMessages;

export function buildJobProviderSelectionReadUrl(
  apiClient: ApiClient,
  path: JobProviderSelectionReadPath
): string {
  return apiClient.url(buildJobProviderSelectionReadPath(path));
}

export async function runJobProviderSelectionRead(
  request: SignedJobProviderSelectionReadRequest,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<JobProviderSelectionReadResult> {
  const operation = getJobProviderSelectionReadOperation();
  const { jobRef } = parseJobProviderSelectionReadRequestUrl(
    request.signedRequest.url
  );
  const result = await executeSignedJsonFetch(request, operation, fetchImpl);
  if (result.kind !== "response") {
    return mapSignedReadFailure(result, FAILURE_MESSAGES);
  }
  return decodeJobProviderSelectionRead(
    result.httpStatus,
    result.bodyText,
    jobRef
  );
}

function decodeJobProviderSelectionRead(
  httpStatus: number,
  bodyText: string,
  jobRef: JobRef
): JobProviderSelectionReadResult {
  if (httpStatus !== 200) return malformedSuccess(httpStatus);
  const parsed = tryParseJsonWithUniqueObjectNames(bodyText);
  if (!parsed.ok || !isSelectionEnvelope(parsed.value)) {
    return malformedSuccess(httpStatus);
  }
  const providerRefs = parseUniqueArrayItems(
    parsed.value.provider_refs,
    (value) => isProviderRef(value) ? value : undefined,
    (providerRef) => providerRef
  );
  if (providerRefs === undefined) return malformedSuccess(httpStatus);
  return Object.freeze({
    status: "success",
    httpStatus: 200,
    response: Object.freeze({
      schemaId: JOB_PROVIDER_SELECTION_RESPONSE_SCHEMA_ID,
      jobRef,
      providerRefs: Object.freeze(providerRefs)
    })
  });
}

function isSelectionEnvelope(
  value: unknown
): value is Record<string, unknown> & { provider_refs: unknown[] } {
  return isRecord(value) &&
    hasExactKeys(value, JOB_PROVIDER_SELECTION_RESPONSE_KEYS) &&
    value.schema_id === JOB_PROVIDER_SELECTION_RESPONSE_SCHEMA_ID &&
    Array.isArray(value.provider_refs) &&
    value.provider_refs.length <= JOB_PROVIDER_SELECTION_MAX_ITEMS;
}

function malformedSuccess(
  httpStatus: number
): JobProviderSelectionReadResult {
  return malformedSignedReadFailure(
    httpStatus,
    FAILURE_MESSAGES.malformedResponseTitle
  );
}
