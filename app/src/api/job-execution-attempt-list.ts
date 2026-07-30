import { tryParseJsonWithUniqueObjectNames } from "../protocol/strict-json";
import {
  hasExactKeys,
  isRecord,
  parseUniqueArrayItems
} from "../protocol/object-shape";

import type { ApiClient } from "./client";
import {
  buildJobExecutionAttemptListPath,
  EXECUTION_ATTEMPT_LIST_ITEM_KEYS,
  EXECUTION_ATTEMPT_LIST_ITEM_REQUIRED_KEYS,
  getJobExecutionAttemptListOperation,
  JOB_EXECUTION_ATTEMPT_LIST_RESPONSE_KEYS,
  JOB_EXECUTION_ATTEMPT_LIST_RESPONSE_SCHEMA_ID,
  parseJobExecutionAttemptListRequestUrl,
  PROVIDER_EXECUTION_CONDITION_KEYS,
  PROVIDER_EXECUTION_FAILURE_KEYS,
  type JobExecutionAttemptListQuery
} from "./contract";
import {
  isExecutionAttemptListCursorTokenOrNull,
  type ExecutionAttemptListCursorToken
} from "./list-cursor-token";
import { isJobRef, type JobRef } from "./job-ref";
import { isProviderRef, type ProviderRef } from "./provider-ref";
import { isPublicDateTimeString } from "./public-date-time";
import {
  requireBoundedPublicStringExclusionContract,
  requirePublicStringSchemaContract
} from "./public-contract-source";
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

const EXECUTION_ATTEMPT_REF_CONTRACT =
  requirePublicStringSchemaContract("ExecutionAttemptRef");
const CONDITION_CODE_CONTRACT =
  requirePublicStringSchemaContract("ExecutionAttemptConditionCode");
const FAILURE_CODE_CONTRACT =
  requirePublicStringSchemaContract("ExecutionAttemptFailureCode");
const FAILURE_MESSAGE_CONTRACT =
  requireBoundedPublicStringExclusionContract("ExecutionAttemptFailureMessage");

declare const EXECUTION_ATTEMPT_REF_TYPE: unique symbol;
export type ExecutionAttemptRef = string & {
  readonly [EXECUTION_ATTEMPT_REF_TYPE]: true;
};

export type ProviderExecutionCondition = Readonly<{
  code: string;
  observedAt: string;
}>;

export type ProviderExecutionFailure = Readonly<{
  code: string;
  message: string;
}>;

type ExecutionAttemptBase = Readonly<{
  executionAttemptRef: ExecutionAttemptRef;
  providerRef: ProviderRef;
  startedAt: string;
  updatedAt: string;
}>;

export type ExecutionAttemptListItem = ExecutionAttemptBase & (
  | Readonly<{
      state: "in_progress";
      providerCondition: ProviderExecutionCondition | null;
      providerFailure?: never;
    }>
  | Readonly<{
      state: "succeeded";
      providerCondition: null;
      providerFailure?: never;
    }>
  | Readonly<{
      state: "failed";
      providerCondition: null;
      providerFailure: ProviderExecutionFailure;
    }>
);

export type SignedJobExecutionAttemptListRequest = SignedGetRequest;

export type JobExecutionAttemptListSuccess = Readonly<{
  attempts: readonly ExecutionAttemptListItem[];
  nextCursor: ExecutionAttemptListCursorToken | null;
}>;

export type JobExecutionAttemptListResult =
  | Readonly<{
      status: "success";
      httpStatus: 200;
      response: JobExecutionAttemptListSuccess;
    }>
  | SignedReadFailure;

const FAILURE_MESSAGES = {
  malformedResponseTitle: "Malformed job-execution-attempt-list response",
  timeout: "Job-execution-attempt-list request timed out.",
  responseTooLarge:
    "Job-execution-attempt-list response exceeded the client limit.",
  networkError: "Job-execution-attempt-list request failed."
} satisfies SignedReadFailureMessages;

export function buildJobExecutionAttemptListUrl(
  apiClient: ApiClient,
  query: JobExecutionAttemptListQuery
): string {
  return apiClient.url(buildJobExecutionAttemptListPath(query));
}

export async function runJobExecutionAttemptList(
  request: SignedJobExecutionAttemptListRequest,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<JobExecutionAttemptListResult> {
  const operation = getJobExecutionAttemptListOperation();
  const scope = parseJobExecutionAttemptListRequestUrl(
    request.signedRequest.url
  );
  const result = await executeSignedJsonFetch(request, operation, fetchImpl);
  return result.kind === "response"
    ? decodeSuccess(result.httpStatus, result.bodyText, scope)
    : mapSignedReadFailure(result, FAILURE_MESSAGES);
}

function decodeSuccess(
  httpStatus: number,
  bodyText: string,
  scope: Readonly<{ jobRef: JobRef; limit: number }>
): JobExecutionAttemptListResult {
  if (httpStatus !== 200) return malformedSuccess(httpStatus);
  const parsed = tryParseJsonWithUniqueObjectNames(bodyText);
  if (!parsed.ok || !isRecord(parsed.value)) return malformedSuccess(httpStatus);
  const value = parsed.value;
  if (
    !hasExactKeys(value, JOB_EXECUTION_ATTEMPT_LIST_RESPONSE_KEYS) ||
    value.schema_id !== JOB_EXECUTION_ATTEMPT_LIST_RESPONSE_SCHEMA_ID ||
    !isJobRef(value.job_ref) ||
    value.job_ref !== scope.jobRef ||
    !Array.isArray(value.attempts) ||
    value.attempts.length > scope.limit ||
    !isExecutionAttemptListCursorTokenOrNull(value.next_cursor)
  ) {
    return malformedSuccess(httpStatus);
  }
  const attempts = parseUniqueArrayItems(
    value.attempts,
    parseItem,
    (item) => item.executionAttemptRef
  );
  if (attempts === undefined) return malformedSuccess(httpStatus);
  // The signed URL owns Job scope; the matching wire job_ref is correlation
  // proof, not a second fact for consumers to carry.
  return Object.freeze({
    status: "success",
    httpStatus,
    response: Object.freeze({
      attempts: Object.freeze(attempts),
      nextCursor: value.next_cursor
    })
  });
}

function parseItem(value: unknown): ExecutionAttemptListItem | undefined {
  if (!isRecord(value)) return undefined;
  const state = value.state;
  const expectedKeys = state === "failed"
    ? EXECUTION_ATTEMPT_LIST_ITEM_KEYS
    : EXECUTION_ATTEMPT_LIST_ITEM_REQUIRED_KEYS;
  if (
    !hasExactKeys(value, expectedKeys) ||
    !EXECUTION_ATTEMPT_REF_CONTRACT.matches(value.execution_attempt_ref) ||
    !isProviderRef(value.provider_ref) ||
    !isPublicDateTimeString(value.started_at) ||
    !isPublicDateTimeString(value.updated_at)
  ) {
    return undefined;
  }
  const base = {
    executionAttemptRef: value.execution_attempt_ref as ExecutionAttemptRef,
    providerRef: value.provider_ref,
    startedAt: value.started_at,
    updatedAt: value.updated_at
  };
  if (state === "in_progress") {
    const condition = value.provider_condition === null
      ? null
      : parseCondition(value.provider_condition);
    return condition === undefined
      ? undefined
      : Object.freeze({
          ...base,
          state,
          providerCondition: condition
        });
  }
  if (state === "succeeded") {
    return value.provider_condition === null
      ? Object.freeze({ ...base, state, providerCondition: null })
      : undefined;
  }
  if (state !== "failed" || value.provider_condition !== null) {
    return undefined;
  }
  const failure = parseFailure(value.provider_failure);
  return failure === undefined
    ? undefined
    : Object.freeze({
        ...base,
        state,
        providerCondition: null,
        providerFailure: failure
      });
}

function parseCondition(value: unknown): ProviderExecutionCondition | undefined {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, PROVIDER_EXECUTION_CONDITION_KEYS) ||
    !CONDITION_CODE_CONTRACT.matches(value.code) ||
    !isPublicDateTimeString(value.observed_at)
  ) {
    return undefined;
  }
  return Object.freeze({ code: value.code, observedAt: value.observed_at });
}

function parseFailure(value: unknown): ProviderExecutionFailure | undefined {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, PROVIDER_EXECUTION_FAILURE_KEYS) ||
    !FAILURE_CODE_CONTRACT.matches(value.code) ||
    !FAILURE_MESSAGE_CONTRACT.matches(value.message)
  ) {
    return undefined;
  }
  return Object.freeze({ code: value.code, message: value.message });
}

function malformedSuccess(httpStatus: number): JobExecutionAttemptListResult {
  return malformedSignedReadFailure(
    httpStatus,
    FAILURE_MESSAGES.malformedResponseTitle
  );
}
