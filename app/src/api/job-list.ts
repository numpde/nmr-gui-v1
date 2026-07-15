import { parseJsonWithUniqueObjectNames } from "../protocol/strict-json";

import type { ApiClient } from "./client";
import { isPublicNonEmptyText } from "./api-scalars";
import {
  isJobListCursorTokenOrNull,
  type JobListCursorToken
} from "./list-cursor-token";
import {
  hasExactKeys,
  isRecord
} from "../protocol/object-shape";
import {
  buildJobListPath,
  getJobListOperation,
  JOB_LIST_MAX_ITEMS,
  JOB_LIST_RESPONSE_KEYS,
  JOB_LIST_RESPONSE_SCHEMA_ID,
  parseJobListRequestUrl,
  type JobListQuery
} from "./contract";
import { parseJobSnapshot, type JobSnapshot } from "./job-snapshot";
import { executeSignedJsonFetch } from "./signed-fetch-transport";
import {
  malformedSignedReadFailure,
  mapSignedReadFailure,
  type SignedReadFailure,
  type SignedReadFailureMessages
} from "./signed-read-failure";

export type { JobListQuery } from "./contract";

export type SignedJobListRequest = {
  method: "GET";
  url: string;
  expectedApiOrigin: string;
  headers: Record<string, string>;
  signal: AbortSignal;
};

export type JobListItem = JobSnapshot;

export type JobListSuccess = {
  schemaId: typeof JOB_LIST_RESPONSE_SCHEMA_ID;
  projectRef: string;
  jobs: JobListItem[];
  nextCursor: JobListCursorToken | null;
};

export type JobListResult =
  | { status: "success"; httpStatus: number; response: JobListSuccess }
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

export async function runJobList(
  request: SignedJobListRequest,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<JobListResult> {
  const operation = getJobListOperation();
  const expectedRequest = parseJobListRequestUrl(request.url);
  const result = await executeSignedJsonFetch(
    request,
    operation.method,
    operation.maxResponseBytes,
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
  expectedProjectRef: string,
  requestedLimit: number
): JobListResult {
  try {
    if (httpStatus !== 200) {
      return malformedSuccess(httpStatus);
    }
    const parsed = parseJsonWithUniqueObjectNames(bodyText);
    const response = parseJobListResponse(
      parsed,
      expectedProjectRef,
      requestedLimit
    );
    if (response === undefined) {
      return malformedSuccess(httpStatus);
    }
    return {
      status: "success",
      httpStatus,
      response
    };
  } catch {
    return malformedSuccess(httpStatus);
  }
}

function parseJobListResponse(
  value: unknown,
  expectedProjectRef: string,
  requestedLimit: number
): JobListSuccess | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  if (
    !hasExactKeys(value, JOB_LIST_RESPONSE_KEYS) ||
    value.schema_id !== JOB_LIST_RESPONSE_SCHEMA_ID ||
    !isPublicNonEmptyText(value.project_ref) ||
    value.project_ref !== expectedProjectRef ||
    !Array.isArray(value.jobs) ||
    value.jobs.length > requestedLimit ||
    !isJobListCursorTokenOrNull(value.next_cursor)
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
  return {
    schemaId: JOB_LIST_RESPONSE_SCHEMA_ID,
    projectRef: value.project_ref,
    jobs,
    nextCursor: value.next_cursor
  };
}

function malformedSuccess(httpStatus: number): JobListResult {
  return malformedSignedReadFailure(httpStatus, FAILURE_MESSAGES.malformedResponseTitle);
}
