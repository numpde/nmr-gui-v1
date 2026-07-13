import type { ApiProblem } from "../problem/problem-response";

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
  JOB_CREATE_RESPONSE_KEYS,
  JOB_CREATE_RESPONSE_SCHEMA_ID,
  parseJobCreateBody,
  type JobCreateRequestBody
} from "./contract";
import { isPublicDateTimeString } from "./public-date-time";
import { executeSignedFetch } from "./signed-fetch-transport";

export type SignedJobCreateRequest = {
  method: "POST";
  url: string;
  headers: Record<string, string>;
  body: string;
  signal: AbortSignal;
};

export type JobCreateSuccess = {
  schemaId: typeof JOB_CREATE_RESPONSE_SCHEMA_ID;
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
  | {
      status: "transport-ambiguous";
      cause: "timeout" | "network-error";
      message: string;
    }
  | {
      status: "transport-ambiguous";
      cause: "response-too-large" | "malformed-success";
      httpStatus: number;
      message: string;
    };

export function buildJobCreateUrl(apiClient: ApiClient): string {
  return apiClient.url(buildJobCreatePath());
}

export function buildUnsignedJobCreateBody(body: JobCreateRequestBody): string {
  return buildJobCreateBody(body);
}

export async function runJobCreate(
  request: SignedJobCreateRequest,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<JobCreateResult> {
  const expectedIdentifiers = identifiersFromSignedRequest(request);
  const result = await executeSignedFetch(request, fetchImpl);
  if (result.kind === "response") {
    return decodeJobCreateSuccess(
      result.httpStatus,
      result.bodyText,
      expectedIdentifiers
    );
  }
  if (result.kind === "malformed-response") {
    return malformedSuccess(result.httpStatus);
  }
  if (result.kind === "timeout") {
    return {
      status: "transport-ambiguous",
      cause: "timeout",
      message: "Job-create outcome is unknown because the request timed out. Retry the exact same submission."
    };
  }
  if (result.kind === "response-too-large") {
    return {
      status: "transport-ambiguous",
      cause: "response-too-large",
      httpStatus: result.httpStatus,
      message: "Job-create outcome is unknown because the response exceeded the client limit. Retry the exact same submission."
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
    status: "transport-ambiguous",
    cause: "network-error",
    message: "Job-create outcome is unknown because the network request failed. Retry the exact same submission."
  };
}

function identifiersFromSignedRequest(
  request: SignedJobCreateRequest
): Pick<JobCreateRequestBody, "jobRef" | "operationRef" | "projectRef" | "analysisKindRef"> {
  const parsedUrl = new URL(request.url);
  if (
    parsedUrl.pathname !== buildJobCreatePath() ||
    parsedUrl.search !== "" ||
    parsedUrl.hash !== ""
  ) {
    throw new Error("Signed Job-create request must target the Job-create route.");
  }
  const body = parseJobCreateBody(request.body);
  return {
    jobRef: body.jobRef,
    operationRef: body.operationRef,
    projectRef: body.projectRef,
    analysisKindRef: body.analysisKindRef
  };
}

function decodeJobCreateSuccess(
  httpStatus: number,
  bodyText: string,
  expectedIdentifiers: Pick<
    JobCreateRequestBody,
    "jobRef" | "operationRef" | "projectRef" | "analysisKindRef"
  >
): JobCreateResult {
  try {
    if (httpStatus !== 200 && httpStatus !== 201) {
      return malformedSuccess(httpStatus);
    }
    const parsed: unknown = JSON.parse(bodyText);
    const response = parseJobCreateResponse(
      httpStatus,
      parsed,
      expectedIdentifiers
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

function parseJobCreateResponse(
  httpStatus: 200 | 201,
  value: unknown,
  expectedIdentifiers: Pick<
    JobCreateRequestBody,
    "jobRef" | "operationRef" | "projectRef" | "analysisKindRef"
  >
): JobCreateSuccess | undefined {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, JOB_CREATE_RESPONSE_KEYS) ||
    value.schema_id !== JOB_CREATE_RESPONSE_SCHEMA_ID ||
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
    value.replayed !== (httpStatus === 200) ||
    !isSha256Fingerprint(value.request_fingerprint) ||
    !isSha256Fingerprint(value.specification_fingerprint) ||
    !isPublicDateTimeString(value.created_at)
  ) {
    return undefined;
  }
  return {
    schemaId: JOB_CREATE_RESPONSE_SCHEMA_ID,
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
    status: "transport-ambiguous",
    cause: "malformed-success",
    httpStatus,
    message: "Job-create outcome is unknown because the API returned an invalid success response. Retry the exact same submission."
  };
}
