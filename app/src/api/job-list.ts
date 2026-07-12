import type { ApiProblem } from "../problem/problem-response";

import type { ApiClient } from "./client";
import {
  isAuthStatus,
  isLikelyClockSkew
} from "./api-problem-classification";
import {
  isJobListCursorToken,
  isJobListCursorTokenOrNull,
  isPublicNonEmptyText,
  isSha256Fingerprint
} from "./api-scalars";
import {
  hasExactKeys,
  isRecord
} from "./api-response-shape";
import {
  buildJobListPath,
  getJobListOperation,
  JOB_LIST_DEFAULT_LIMIT,
  JOB_LIST_MAX_ITEMS,
  JOB_LIST_RESPONSE_KEYS,
  JOB_LIST_RESPONSE_SCHEMA_ID,
  JOB_SNAPSHOT_KEYS,
  type JobListQuery
} from "./contract";
import { isPublicDateTimeString } from "./public-date-time";
import { executeSignedFetch } from "./signed-fetch-transport";

export type { JobListQuery } from "./contract";

export type SignedJobListRequest = {
  method: "GET";
  url: string;
  headers: Record<string, string>;
  signal: AbortSignal;
};

export type JobListItem = {
  actorRef: string;
  createdAt: string;
  jobRef: string;
  operationRef: string;
  projectRef: string;
  requestFingerprint: string;
  specificationFingerprint: string;
  state: "submitted";
  analysisKindRef: string;
};

export type JobListSuccess = {
  schemaId: typeof JOB_LIST_RESPONSE_SCHEMA_ID;
  projectRef: string;
  jobs: JobListItem[];
  nextCursor: string | null;
};

export type JobListResult =
  | { status: "success"; httpStatus: number; response: JobListSuccess }
  | { status: "auth-failure"; httpStatus: number; problem: ApiProblem }
  | { status: "clock-skew"; httpStatus: number; problem: ApiProblem }
  | { status: "problem"; httpStatus: number; problem: ApiProblem }
  | { status: "malformed-success"; httpStatus: number; problem: ApiProblem }
  | { status: "timeout"; message: string }
  | { status: "response-too-large"; httpStatus: number; message: string }
  | { status: "network-error"; message: string };

export function buildJobListUrl(apiClient: ApiClient, query: JobListQuery): string {
  return apiClient.url(buildJobListPath(query));
}

export async function runJobList(
  request: SignedJobListRequest,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<JobListResult> {
  const expectedRequest = expectedJobListRequestFromSignedUrl(request.url);
  const result = await executeSignedFetch(request, fetchImpl);
  if (result.kind === "response") {
    return decodeJobListSuccess(
      result.httpStatus,
      result.bodyText,
      expectedRequest.projectRef,
      expectedRequest.limit
    );
  }
  if (result.kind === "timeout") {
    return { status: "timeout", message: "Job-list request timed out." };
  }
  if (result.kind === "response-too-large") {
    return {
      status: "response-too-large",
      httpStatus: result.httpStatus,
      message: "Job-list response exceeded the client limit."
    };
  }
  if (result.kind === "problem") {
    const { httpStatus, problem } = result;
    if (isAuthStatus(httpStatus) && isLikelyClockSkew(problem)) {
      return { status: "clock-skew", httpStatus, problem };
    }
    if (isAuthStatus(httpStatus)) {
      return { status: "auth-failure", httpStatus, problem };
    }
    return { status: "problem", httpStatus, problem };
  }
  return {
    status: "network-error",
    message: "Job-list request failed."
  };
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
    const parsed: unknown = JSON.parse(bodyText);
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
  const jobs = value.jobs.map((job) =>
    parseJobListItem(job, expectedProjectRef)
  );
  if (jobs.some((job) => job === undefined)) {
    return undefined;
  }
  return {
    schemaId: JOB_LIST_RESPONSE_SCHEMA_ID,
    projectRef: value.project_ref,
    jobs: jobs as JobListItem[],
    nextCursor: value.next_cursor
  };
}

function expectedJobListRequestFromSignedUrl(url: string): {
  projectRef: string;
  limit: number;
} {
  const parsed = new URL(url);
  if (
    parsed.pathname !== getJobListOperation().pathTemplate ||
    parsed.hash !== ""
  ) {
    throw new Error("Signed Job-list request must target the Job-list route.");
  }
  const searchParams = parsed.searchParams;
  if (
    Array.from(searchParams.keys()).some(
      (name) => name !== "project_ref" && name !== "limit" && name !== "cursor"
    )
  ) {
    throw new Error("Signed Job-list request has unsupported query fields.");
  }
  const projectRefs = searchParams.getAll("project_ref");
  const limits = searchParams.getAll("limit");
  const cursors = searchParams.getAll("cursor");
  const projectRef = projectRefs[0];
  if (projectRefs.length !== 1 || !isPublicNonEmptyText(projectRef)) {
    throw new Error(
      "Signed Job-list request must contain one valid project_ref."
    );
  }
  if (limits.length > 1 || !isValidSignedLimit(limits[0])) {
    throw new Error("Signed Job-list request has an invalid limit.");
  }
  if (
    cursors.length > 1 ||
    (cursors.length === 1 && !isJobListCursorToken(cursors[0]))
  ) {
    throw new Error("Signed Job-list request has an invalid cursor.");
  }
  return {
    projectRef,
    limit: limits.length === 0 ? JOB_LIST_DEFAULT_LIMIT : Number(limits[0])
  };
}

function isValidSignedLimit(value: string | undefined): boolean {
  if (value === undefined) return true;
  if (!/^[1-9][0-9]*$/.test(value)) return false;
  const limit = Number(value);
  return Number.isInteger(limit) && limit <= JOB_LIST_MAX_ITEMS;
}

function parseJobListItem(
  value: unknown,
  expectedProjectRef: string
): JobListItem | undefined {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, JOB_SNAPSHOT_KEYS) ||
    value.state !== "submitted"
  ) {
    return undefined;
  }
  if (
    !isPublicNonEmptyText(value.actor_ref) ||
    !isPublicNonEmptyText(value.analysis_kind_ref) ||
    !isPublicNonEmptyText(value.job_ref) ||
    !isPublicNonEmptyText(value.operation_ref) ||
    !isPublicNonEmptyText(value.project_ref) ||
    value.project_ref !== expectedProjectRef ||
    !isSha256Fingerprint(value.request_fingerprint) ||
    !isSha256Fingerprint(value.specification_fingerprint) ||
    !isPublicDateTimeString(value.created_at)
  ) {
    return undefined;
  }
  return {
    actorRef: value.actor_ref,
    analysisKindRef: value.analysis_kind_ref,
    createdAt: value.created_at,
    jobRef: value.job_ref,
    operationRef: value.operation_ref,
    projectRef: value.project_ref,
    requestFingerprint: value.request_fingerprint,
    specificationFingerprint: value.specification_fingerprint,
    state: "submitted"
  };
}

function malformedSuccess(httpStatus: number): JobListResult {
  return {
    status: "malformed-success",
    httpStatus,
    problem: {
      status: httpStatus,
      title: "Malformed job-list response"
    }
  };
}
