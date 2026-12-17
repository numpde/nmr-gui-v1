import { tryParseJsonWithUniqueObjectNames } from "../protocol/strict-json";
import type { components } from "../generated/nmr-api/public-api";

import type { ApiClient } from "./client";
import { operation as generatedOperation } from "../generated/nmr-api/operation-jobExecutionAttemptList";
import { apiOperation, singleJsonSuccess } from "./public-operation-contract";
import { buildListRequestPath, parseListRequestUrl } from "./public-list-query";
import { parseLiteralPathParameter } from "./literal-path-parameter";
import { isExecutionAttemptListCursorToken, type ExecutionAttemptListCursorToken } from "./list-cursor-token";
import { isJobRef, requireJobRef, type JobRef } from "./job-ref";
import type { ProviderRef } from "./provider-ref";
import type { ExecutionAttemptRef } from "./execution-attempt-ref";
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

export type JobExecutionAttemptListQuery = {
  jobRef: JobRef;
  includeDiagnostic?: boolean;
  limit?: number;
  cursor?: ExecutionAttemptListCursorToken;
};
export type ParsedJobExecutionAttemptListRequest = Readonly<{
  jobRef: JobRef;
  includeDiagnostic?: boolean;
  limit: number;
  cursor?: ExecutionAttemptListCursorToken;
}>;
export const JOB_EXECUTION_ATTEMPT_LIST_RESPONSE_SCHEMA_ID = generatedOperation.responseSchemaId;
export const JOB_EXECUTION_ATTEMPT_LIST_DEFAULT_LIMIT = generatedOperation.pagination.defaultLimit;
export const JOB_EXECUTION_ATTEMPT_LIST_MAX_ITEMS = generatedOperation.pagination.maximumLimit;
export const JOB_EXECUTION_ATTEMPT_LIST_OPERATION = apiOperation(generatedOperation);
const operation = JOB_EXECUTION_ATTEMPT_LIST_OPERATION;
const generatedSuccess = singleJsonSuccess(generatedOperation);

export type { ExecutionAttemptRef } from "./execution-attempt-ref";

export type ProviderExecutionCondition = Readonly<{
  code: string;
  observedAt: string;
}>;

export type ProviderExecutionFailure = Readonly<{
  code: string;
  message: string;
  details?: string;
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
      state: "expired";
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

export function buildJobExecutionAttemptListPath(
  query: JobExecutionAttemptListQuery
): `/${string}` {
  const path = generatedOperation.pathTemplate.replace(
    "{job_ref}", requireJobRef("Job reference", query.jobRef)
  );
  return buildListRequestPath({
    path,
    leadingQueryParts: query.includeDiagnostic === undefined
      ? [] : [`include_diagnostic=${query.includeDiagnostic}`],
    limit: query.limit,
    cursor: query.cursor,
    maximumLimit: JOB_EXECUTION_ATTEMPT_LIST_MAX_ITEMS,
    maxQueryBytes: generatedOperation.maxQueryBytes,
    isCursor: isExecutionAttemptListCursorToken,
    label: "Job-execution-attempt-list"
  });
}

export function parseJobExecutionAttemptListRequestUrl(
  url: string
): ParsedJobExecutionAttemptListRequest {
  const parsedUrl = new URL(url);
  const jobRef = parseLiteralPathParameter(
    parsedUrl.pathname, generatedOperation.pathTemplate, "{job_ref}", isJobRef
  );
  if (jobRef === undefined) {
    throw new Error("Signed Job-execution-attempt-list request must contain one valid literal job_ref path scope.");
  }
  const parsed = parseListRequestUrl(url, {
    expectedPath: parsedUrl.pathname,
    operation: generatedOperation,
    allowedNames: ["include_diagnostic", "limit", "cursor"],
    defaultLimit: JOB_EXECUTION_ATTEMPT_LIST_DEFAULT_LIMIT,
    maxItems: JOB_EXECUTION_ATTEMPT_LIST_MAX_ITEMS,
    isCursor: isExecutionAttemptListCursorToken,
    label: "Job-execution-attempt-list"
  });
  const diagnostic = parsed.url.searchParams.get("include_diagnostic");
  if (diagnostic !== null && diagnostic !== "true" && diagnostic !== "false") {
    throw new Error("Set include_diagnostic to true or false.");
  }
  return diagnostic === null
    ? { jobRef, ...parsed.pagination }
    : { jobRef, includeDiagnostic: diagnostic === "true", ...parsed.pagination };
}

export async function runJobExecutionAttemptList(
  request: SignedJobExecutionAttemptListRequest,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<JobExecutionAttemptListResult> {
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
  scope: ParsedJobExecutionAttemptListRequest
): JobExecutionAttemptListResult {
  if (httpStatus !== generatedSuccess.status) return malformedSuccess(httpStatus);
  const parsed = tryParseJsonWithUniqueObjectNames(bodyText);
  if (!parsed.ok || !generatedSuccess.validate(parsed.value)) {
    return malformedSuccess(httpStatus);
  }
  const value = parsed.value;
  if (
    value.job_ref !== scope.jobRef ||
    value.attempts.length > scope.limit ||
    (!scope.includeDiagnostic && value.attempts.some(item => item.provider_failure?.diagnostic != null))
  ) {
    return malformedSuccess(httpStatus);
  }
  const attempts = value.attempts.map(transformItem);
  if (new Set(attempts.map((item) => item.executionAttemptRef)).size !== attempts.length) {
    return malformedSuccess(httpStatus);
  }
  // The signed URL owns Job scope; the matching wire job_ref is correlation
  // proof, not a second fact for consumers to carry.
  return Object.freeze({
    status: "success",
    httpStatus,
    response: Object.freeze({
      attempts: Object.freeze(attempts),
      nextCursor: value.next_cursor as ExecutionAttemptListCursorToken | null
    })
  });
}

function transformItem(
  candidate: components["schemas"]["ExecutionAttemptListItemV1"]
): ExecutionAttemptListItem {
  const state = candidate.state;
  const base = {
    executionAttemptRef: candidate.execution_attempt_ref as ExecutionAttemptRef,
    providerRef: candidate.provider_ref as ProviderRef,
    startedAt: candidate.started_at as string,
    updatedAt: candidate.updated_at as string
  };
  if (state === "in_progress") {
    const condition = candidate.provider_condition === null
      ? null
      : transformCondition(candidate.provider_condition!);
    return Object.freeze({ ...base, state, providerCondition: condition });
  }
  if (state === "succeeded" || state === "expired") {
    return Object.freeze({ ...base, state, providerCondition: null });
  }
  return Object.freeze({
    ...base,
    state: "failed",
    providerCondition: null,
    providerFailure: transformFailure(candidate.provider_failure!)
  });
}

function transformCondition(
  condition: components["schemas"]["ProviderExecutionConditionV1"]
): ProviderExecutionCondition {
  return Object.freeze({ code: condition.code, observedAt: condition.observed_at });
}

function transformFailure(
  failure: components["schemas"]["ProviderExecutionFailureV1"]
): ProviderExecutionFailure {
  const { code, message, diagnostic } = failure;
  if (!diagnostic) return Object.freeze({ code, message });

  // The API supplies a forward tree. Show each fact once, without following links.
  const relations = new Map<number, string>();
  const details = diagnostic.nodes.map((node, index) => {
    if (node.cause !== null) relations.set(node.cause, "Caused by ");
    if (node.context !== null) relations.set(node.context, "During handling of ");
    for (const child of node.children) relations.set(child, "Related ");
    const text = node.message.map(part => typeof part === "string"
      ? part : "withheld" in part ? "[withheld]" : part.text).join("");
    const label = node.error_type ?? "Provider report";
    const relation = relations.get(index) ?? "";
    return `${relation}${label}: ${text}${node.omitted ? " [details omitted]" : ""}`;
  }).join("\n");
  return Object.freeze({ code, message, details });
}

function malformedSuccess(httpStatus: number): JobExecutionAttemptListResult {
  return malformedSignedReadFailure(
    httpStatus,
    FAILURE_MESSAGES.malformedResponseTitle
  );
}
