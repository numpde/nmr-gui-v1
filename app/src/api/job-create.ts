import {
  decodeProblemResponseEnvelope,
  type ApiProblem
} from "../problem/problem-response";

import type { ApiClient } from "./client";
import {
  buildJobCreateBody,
  buildJobCreatePath,
  getJobCreateOperation,
  type JobCreateRequestBody
} from "./contract";

const JOB_CREATE_SCHEMA_ID = "nmr.job.create.response.v1";
const JOB_CREATE_RESPONSE_KEYS = [
  "actor_ref",
  "created_at",
  "analysis_kind_ref",
  "job_ref",
  "operation_ref",
  "project_ref",
  "replayed",
  "request_fingerprint",
  "schema_id",
  "specification_fingerprint"
];

export type SignedJobCreateRequest = {
  method: "POST";
  url: string;
  headers: Record<string, string>;
  body: string;
};

export type ExpectedJobCreateIdentifiers = {
  jobRef: string;
  operationRef: string;
  projectRef: string;
  analysisKindRef: string;
};

export type JobCreateSuccess = {
  schemaId: typeof JOB_CREATE_SCHEMA_ID;
  actorRef: string;
  analysisKindRef: string;
  createdAt: string;
  jobRef: string;
  operationRef: string;
  projectRef: string;
  replayed: boolean;
  requestFingerprint: string;
  specificationFingerprint: string;
};

export type JobCreateResult =
  | { status: "success"; httpStatus: 200 | 201; response: JobCreateSuccess }
  | { status: "auth-failure"; httpStatus: number; problem: ApiProblem }
  | { status: "clock-skew"; httpStatus: number; problem: ApiProblem }
  | { status: "problem"; httpStatus: number; problem: ApiProblem }
  | { status: "malformed-success"; httpStatus: number; problem: ApiProblem }
  | { status: "network-error"; message: string };

export function buildJobCreateUrl(apiClient: ApiClient): string {
  getJobCreateOperation();
  return apiClient.url(buildJobCreatePath());
}

export function buildUnsignedJobCreateBody(body: JobCreateRequestBody): string {
  return buildJobCreateBody(body);
}

export async function runJobCreate(
  request: SignedJobCreateRequest,
  expectedIdentifiers: ExpectedJobCreateIdentifiers,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<JobCreateResult> {
  try {
    const response = await fetchImpl(request.url, {
      method: request.method,
      headers: {
        Accept: "application/json, application/problem+json",
        ...request.headers
      },
      body: request.body,
      cache: "no-store",
      credentials: "omit",
      redirect: "error"
    });

    if (response.ok) {
      return decodeJobCreateSuccess(
        response.status,
        await response.text(),
        expectedIdentifiers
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
      message: "Job-create request failed."
    };
  }
}

function decodeJobCreateSuccess(
  httpStatus: number,
  bodyText: string,
  expectedIdentifiers: ExpectedJobCreateIdentifiers
): JobCreateResult {
  try {
    if (httpStatus !== 200 && httpStatus !== 201) {
      return malformedSuccess(httpStatus);
    }
    const parsed: unknown = JSON.parse(bodyText);
    const response = parseJobCreateResponse(parsed, expectedIdentifiers);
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

function parseJobCreateResponse(
  value: unknown,
  expectedIdentifiers: ExpectedJobCreateIdentifiers
): JobCreateSuccess | undefined {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, JOB_CREATE_RESPONSE_KEYS) ||
    value.schema_id !== JOB_CREATE_SCHEMA_ID ||
    !isPublicNonEmptyText(value.actor_ref) ||
    !isPublicNonEmptyText(value.analysis_kind_ref) ||
    !isPublicNonEmptyText(value.job_ref) ||
    !isPublicNonEmptyText(value.operation_ref) ||
    !isPublicNonEmptyText(value.project_ref) ||
    value.job_ref !== expectedIdentifiers.jobRef ||
    value.operation_ref !== expectedIdentifiers.operationRef ||
    value.project_ref !== expectedIdentifiers.projectRef ||
    value.analysis_kind_ref !== expectedIdentifiers.analysisKindRef ||
    typeof value.replayed !== "boolean" ||
    !isSha256Fingerprint(value.request_fingerprint) ||
    !isSha256Fingerprint(value.specification_fingerprint) ||
    !isPublicDateTimeString(value.created_at)
  ) {
    return undefined;
  }
  return {
    schemaId: JOB_CREATE_SCHEMA_ID,
    actorRef: value.actor_ref,
    analysisKindRef: value.analysis_kind_ref,
    createdAt: value.created_at,
    jobRef: value.job_ref,
    operationRef: value.operation_ref,
    projectRef: value.project_ref,
    replayed: value.replayed,
    requestFingerprint: value.request_fingerprint,
    specificationFingerprint: value.specification_fingerprint
  };
}

function malformedSuccess(httpStatus: number): JobCreateResult {
  return {
    status: "malformed-success",
    httpStatus,
    problem: {
      status: httpStatus,
      title: "Malformed job-create response"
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

function isSha256Fingerprint(value: unknown): value is string {
  return typeof value === "string" && /^sha256:[0-9a-f]{64}$/.test(value);
}

function isPublicDateTimeString(value: unknown): value is string {
  if (typeof value !== "string") {
    return false;
  }
  const match =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?Z$/.exec(
      value
    );
  if (match === null) {
    return false;
  }
  const [, year, month, day, hour, minute, second] = match;
  const date = new Date(value);
  return (
    Number.isFinite(date.getTime()) &&
    date.getUTCFullYear() === Number(year) &&
    date.getUTCMonth() + 1 === Number(month) &&
    date.getUTCDate() === Number(day) &&
    date.getUTCHours() === Number(hour) &&
    date.getUTCMinutes() === Number(minute) &&
    date.getUTCSeconds() === Number(second)
  );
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
