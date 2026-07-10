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
  isPublicNonEmptyText,
  isSha256Fingerprint
} from "./api-scalars";
import {
  hasExactKeys,
  isRecord
} from "./api-response-shape";
import {
  buildJobCreateBody,
  buildJobCreatePath,
  getJobCreateOperation,
  type JobCreateRequestBody
} from "./contract";
import { isPublicDateTimeString } from "./public-date-time";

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
