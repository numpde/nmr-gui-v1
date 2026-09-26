import { tryParseJsonWithUniqueObjectNames } from "../protocol/strict-json";

import type { ApiClient } from "./client";
import { isProjectRef, type ProjectRef } from "./project-ref";
import {
  isJobListCursorToken,
  type JobListCursorToken
} from "./list-cursor-token";
import { encodeQueryComponent } from "../protocol/query-component";
import { RequestInputError } from "./request-input-error";
import { operation as generatedOperation } from "../generated/nmr-api/operation-jobList";
import { apiOperation, singleJsonSuccess } from "./public-operation-contract";
import { buildListRequestPath, parseListRequestUrl } from "./public-list-query";
import { parseJobSnapshot, type JobSnapshot } from "./job-snapshot";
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

export type JobListQuery = {
  projectRef: ProjectRef;
  limit?: number;
  cursor?: JobListCursorToken;
};
export const JOB_LIST_RESPONSE_SCHEMA_ID = generatedOperation.responseSchemaId;
export const JOB_LIST_DEFAULT_LIMIT = generatedOperation.pagination.defaultLimit;
export const JOB_LIST_MAX_ITEMS = generatedOperation.pagination.maximumLimit;
export const JOB_LIST_OPERATION = apiOperation(generatedOperation);
const operation = JOB_LIST_OPERATION;
const generatedSuccess = singleJsonSuccess(generatedOperation);

export type SignedJobListRequest = SignedGetRequest;

export type JobListItem = JobSnapshot;

export type JobListSuccess = {
  schemaId: typeof JOB_LIST_RESPONSE_SCHEMA_ID;
  projectRef: ProjectRef;
  jobs: readonly JobListItem[];
  nextCursor: JobListCursorToken | null;
};

export type JobListResult =
  | { status: "success"; httpStatus: 200; response: JobListSuccess }
  | SignedReadFailure;

const FAILURE_MESSAGES = {
  malformedResponseTitle: "Malformed job-list response",
  timeout: "Job-list request timed out.",
  responseTooLarge: "Job-list response exceeded the client limit.",
  networkError: "Job-list request failed."
} satisfies SignedReadFailureMessages;

export function buildJobListUrl(apiClient: ApiClient, query: JobListQuery): string {
  return apiClient.url(buildJobListPath(query));
}

export function buildJobListPath(query: JobListQuery): `/${string}` {
  if (!isProjectRef(query.projectRef)) {
    throw new RequestInputError({ code: "job-list-project-ref-missing" });
  }
  return buildListRequestPath({
    path: generatedOperation.pathTemplate,
    leadingQueryParts: [`project_ref=${encodeQueryComponent(query.projectRef)}`],
    limit: query.limit,
    cursor: query.cursor,
    maximumLimit: JOB_LIST_MAX_ITEMS,
    maxQueryBytes: generatedOperation.maxQueryBytes,
    isCursor: isJobListCursorToken,
    label: "Job-list"
  });
}

export function parseJobListRequestUrl(url: string): {
  projectRef: ProjectRef;
  limit: number;
  cursor?: JobListCursorToken;
} {
  const parsed = parseListRequestUrl(url, {
    expectedPath: generatedOperation.pathTemplate,
    operation: generatedOperation,
    allowedNames: ["project_ref", "limit", "cursor"],
    defaultLimit: JOB_LIST_DEFAULT_LIMIT,
    maxItems: JOB_LIST_MAX_ITEMS,
    isCursor: isJobListCursorToken,
    label: "Job-list"
  });
  const refs = parsed.url.searchParams.getAll("project_ref");
  if (refs.length !== 1 || !isProjectRef(refs[0])) {
    throw new Error("Signed Job-list request must contain one valid project_ref.");
  }
  return { projectRef: refs[0], ...parsed.pagination };
}

export async function runJobList(
  request: SignedJobListRequest,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<JobListResult> {
  const expectedRequest = parseJobListRequestUrl(request.signedRequest.url);
  const result = await executeSignedJsonFetch(
    request,
    operation,
    fetchImpl
  );
  if (result.kind === "response") {
    return decodeJobListSuccess(
      result.httpStatus,
      result.bodyText,
      expectedRequest.projectRef,
      expectedRequest.limit
    );
  }
  return mapSignedReadFailure(result, FAILURE_MESSAGES);
}

function decodeJobListSuccess(
  httpStatus: number,
  bodyText: string,
  expectedProjectRef: ProjectRef,
  requestedLimit: number
): JobListResult {
  if (httpStatus !== generatedSuccess.status) return malformedSuccess(httpStatus);
  const parsed = tryParseJsonWithUniqueObjectNames(bodyText);
  if (!parsed.ok) return malformedSuccess(httpStatus);
  const response = parseJobListResponse(
    parsed.value,
    expectedProjectRef,
    requestedLimit
  );
  if (response === undefined) return malformedSuccess(httpStatus);
  return { status: "success", httpStatus, response };
}

function parseJobListResponse(
  value: unknown,
  expectedProjectRef: ProjectRef,
  requestedLimit: number
): JobListSuccess | undefined {
  if (
    !generatedSuccess.validate(value) ||
    value.project_ref !== expectedProjectRef ||
    value.jobs.length > requestedLimit
  ) {
    return undefined;
  }
  const jobs: JobListItem[] = [];
  const jobRefs = new Set<string>();
  const operationRefs = new Set<string>();
  for (const rawJob of value.jobs) {
    const job = parseJobSnapshot(rawJob);
    if (
      job === undefined ||
      job.projectRef !== expectedProjectRef ||
      jobRefs.has(job.jobRef) ||
      operationRefs.has(job.operationRef)
    ) {
      return undefined;
    }
    jobRefs.add(job.jobRef);
    operationRefs.add(job.operationRef);
    jobs.push(job);
  }
  return Object.freeze({
    schemaId: JOB_LIST_RESPONSE_SCHEMA_ID,
    projectRef: expectedProjectRef,
    jobs: Object.freeze(jobs),
    nextCursor: value.next_cursor as JobListCursorToken | null
  });
}

function malformedSuccess(httpStatus: number): JobListResult {
  return malformedSignedReadFailure(httpStatus, FAILURE_MESSAGES.malformedResponseTitle);
}
