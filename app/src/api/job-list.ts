import {
  decodeProblemResponseEnvelope,
  type ApiProblem
} from "../problem/problem-response";

import type { ApiClient } from "./client";
import {
  isAuthStatus,
  isLikelyClockSkew
} from "./api-problem-classification";
import {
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
  JOB_LIST_RESPONSE_KEYS,
  JOB_LIST_RESPONSE_SCHEMA_ID,
  JOB_SNAPSHOT_KEYS
} from "./contract";
import { isPublicDateTimeString } from "./public-date-time";

export type JobListQuery = {
  projectRef: string;
  limit?: number;
  cursor?: string;
};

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
  | { status: "network-error"; message: string };

export function buildJobListUrl(apiClient: ApiClient, query: JobListQuery): string {
  getJobListOperation();
  return apiClient.url(buildJobListPath(query));
}

export async function runJobList(
  request: SignedJobListRequest,
  expectedProjectRef: string,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<JobListResult> {
  try {
    const response = await fetchImpl(request.url, {
      method: request.method,
      headers: {
        Accept: "application/json, application/problem+json",
        ...request.headers
      },
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      signal: request.signal
    });

    if (response.ok) {
      return decodeJobListSuccess(
        response.status,
        await response.text(),
        expectedProjectRef
      );
    }

    const { problem } = decodeProblemResponseEnvelope(
      response.status,
      response.headers.get("content-type"),
      await response.text()
    );
    if (isAuthStatus(response.status) && isLikelyClockSkew(problem)) {
      return { status: "clock-skew", httpStatus: response.status, problem };
    }
    if (isAuthStatus(response.status)) {
      return { status: "auth-failure", httpStatus: response.status, problem };
    }
    return { status: "problem", httpStatus: response.status, problem };
  } catch (error) {
    if (request.signal.aborted) {
      throw error;
    }
    return {
      status: "network-error",
      message: "Job-list request failed."
    };
  }
}

function decodeJobListSuccess(
  httpStatus: number,
  bodyText: string,
  expectedProjectRef: string
): JobListResult {
  try {
    if (httpStatus !== 200) {
      return malformedSuccess(httpStatus);
    }
    const parsed: unknown = JSON.parse(bodyText);
    const response = parseJobListResponse(parsed, expectedProjectRef);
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
  expectedProjectRef: string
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
