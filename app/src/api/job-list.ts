import {
  decodeProblemResponseEnvelope,
  type ApiProblem
} from "../problem/problem-response";

import type { ApiClient } from "./client";
import { buildJobListPath, getJobListOperation } from "./contract";

const JOB_LIST_SCHEMA_ID = "nmr.job.list.response.v1";
const JOB_LIST_RESPONSE_KEYS = [
  "schema_id",
  "project_ref",
  "jobs",
  "next_cursor"
];
const JOB_LIST_ITEM_KEYS = [
  "actor_ref",
  "created_at",
  "analysis_kind_ref",
  "job_ref",
  "operation_ref",
  "project_ref",
  "request_fingerprint",
  "specification_fingerprint",
  "state"
];

export type JobListQuery = {
  projectRef: string;
  limit?: number;
  cursor?: string;
};

export type SignedJobListRequest = {
  method: "GET";
  url: string;
  headers: Record<string, string>;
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
  schemaId: typeof JOB_LIST_SCHEMA_ID;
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
      redirect: "error"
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
  } catch {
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
    value.schema_id !== JOB_LIST_SCHEMA_ID ||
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
    schemaId: JOB_LIST_SCHEMA_ID,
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
    !hasExactKeys(value, JOB_LIST_ITEM_KEYS) ||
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasExactKeys(
  value: Record<string, unknown>,
  expectedKeys: string[]
): boolean {
  const keys = Object.keys(value);
  return (
    keys.length === expectedKeys.length &&
    expectedKeys.every((key) =>
      Object.prototype.hasOwnProperty.call(value, key)
    )
  );
}

function isPublicNonEmptyText(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.trim() === value &&
    !/[\u0000-\u001F\u007F-\u009F\u00AD\u061C\u200B-\u200F\u2028-\u202E\u2060-\u206F\uFEFF\uFFF9-\uFFFB]/u.test(
      value
    )
  );
}

function isJobListCursorTokenOrNull(value: unknown): value is string | null {
  return (
    value === null ||
    (typeof value === "string" && /^[A-Za-z0-9_-]+$/.test(value))
  );
}

function isSha256Fingerprint(value: unknown): value is string {
  return typeof value === "string" && /^sha256:[0-9a-f]{64}$/.test(value);
}

function isPublicDateTimeString(value: unknown): value is string {
  if (typeof value !== "string") {
    return false;
  }
  const match =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.exec(
      value
    );
  if (match === null) {
    return false;
  }
  const [, yearText, monthText, dayText, hourText, minuteText, secondText] =
    match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const second = Number(secondText);
  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > daysInMonth(year, month) ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  ) {
    return false;
  }
  return !Number.isNaN(Date.parse(value));
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function isAuthStatus(status: number): boolean {
  return status === 401 || status === 403;
}

function isLikelyClockSkew(problem: ApiProblem): boolean {
  const problemText = [problem.title, problem.detail, problem.type]
    .filter((value) => value !== undefined)
    .join(" ");
  return /\b(clock|created|expired|expires|signature expired|timestamp)\b/i.test(
    problemText
  );
}
