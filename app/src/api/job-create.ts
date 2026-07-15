import {
  problemResponseEvidence,
  type ProblemResponseEvidence
} from "../problem/problem-response";
import { parseJsonWithUniqueObjectNames } from "../protocol/strict-json";

import type { ApiClient } from "./client";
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
  isDefinitiveJobCreateRejectionStatus,
  JOB_CREATE_RESPONSE_KEYS,
  JOB_CREATE_RESPONSE_SCHEMA_ID,
  parseJobCreateBody,
  type JobCreateRequestBody
} from "./contract";
import {
  jobCreateFingerprints,
  type JobCreateFingerprints
} from "./job-create-identity";
import { isPublicDateTimeString } from "./public-date-time";
import { executeSignedJsonFetch } from "./signed-fetch-transport";

export type SignedJobCreateRequest = {
  method: "POST";
  url: string;
  expectedApiOrigin: string;
  headers: Record<string, string>;
  body: string;
  expectedActorRef: string;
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
  | { status: "committed"; httpStatus: 200 | 201; response: JobCreateSuccess }
  | ({
      status: "rejected";
      httpStatus: number;
    } & ProblemResponseEvidence)
  | {
      status: "unconfirmed";
      cause: "timeout" | "network-error";
      message: string;
    }
  | {
      status: "unconfirmed";
      cause:
        | "response-too-large"
        | "malformed-success";
      httpStatus: number;
      message: string;
    }
  | ({
      status: "unconfirmed";
      cause: "unconfirmed-response";
      httpStatus: number;
      message: string;
    } & ProblemResponseEvidence);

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
  const operation = getJobCreateOperation();
  const expectedRequest = requestFromSignedRequest(request);
  const result = await executeSignedJsonFetch(
    request,
    operation.method,
    fetchImpl
  );
  if (result.kind === "response") {
    return await decodeJobCreateSuccess(
      result.httpStatus,
      result.bodyText,
      expectedRequest,
      request.expectedActorRef
    );
  }
  if (result.kind === "malformed-response") {
    return malformedSuccess(result.httpStatus);
  }
  if (result.kind === "timeout") {
    return {
      status: "unconfirmed",
      cause: "timeout",
      message: "The API did not confirm whether this job was accepted because the response timed out. Retry the same submission."
    };
  }
  if (result.kind === "response-too-large") {
    return {
      status: "unconfirmed",
      cause: "response-too-large",
      httpStatus: result.httpStatus,
      message: "The API response exceeded the client limit, so acceptance is unconfirmed. Retry the same submission."
    };
  }
  if (result.kind === "problem") {
    const { httpStatus } = result;
    if (isDefinitiveJobCreateRejectionStatus(httpStatus)) {
      return {
        status: "rejected",
        httpStatus,
        ...problemResponseEvidence(result)
      };
    }
    return {
      status: "unconfirmed",
      cause: "unconfirmed-response",
      httpStatus,
      ...problemResponseEvidence(result),
      message:
        "Job-create acceptance is unconfirmed because the API did not return a definitive outcome. Retry the same submission."
    };
  }
  return {
    status: "unconfirmed",
    cause: "network-error",
    message: "The API did not confirm whether this job was accepted because the network request failed. Retry the same submission."
  };
}

function requestFromSignedRequest(
  request: SignedJobCreateRequest
): JobCreateRequestBody {
  if (!isPublicNonEmptyText(request.expectedActorRef)) {
    throw new Error("Signed Job-create request must identify its expected actor.");
  }
  const parsedUrl = new URL(request.url);
  if (
    parsedUrl.pathname !== buildJobCreatePath() ||
    parsedUrl.search !== "" ||
    parsedUrl.hash !== ""
  ) {
    throw new Error("Signed Job-create request must target the Job-create route.");
  }
  return parseJobCreateBody(request.body);
}

async function decodeJobCreateSuccess(
  httpStatus: number,
  bodyText: string,
  expectedRequest: JobCreateRequestBody,
  expectedActorRef: string
): Promise<JobCreateResult> {
  try {
    if (httpStatus !== 200 && httpStatus !== 201) {
      return malformedSuccess(httpStatus);
    }
    const expectedFingerprints = await jobCreateFingerprints(expectedRequest);
    const parsed = parseJsonWithUniqueObjectNames(bodyText);
    const response = parseJobCreateResponse(
      httpStatus,
      parsed,
      expectedRequest,
      expectedFingerprints,
      expectedActorRef
    );
    if (response === undefined) {
      return malformedSuccess(httpStatus);
    }
    return {
      status: "committed",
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
  >,
  expectedFingerprints: JobCreateFingerprints,
  expectedActorRef: string
): JobCreateSuccess | undefined {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, JOB_CREATE_RESPONSE_KEYS) ||
    value.schema_id !== JOB_CREATE_RESPONSE_SCHEMA_ID ||
    value.actor_ref !== expectedActorRef ||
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
    value.request_fingerprint !== expectedFingerprints.requestFingerprint ||
    !isSha256Fingerprint(value.specification_fingerprint) ||
    value.specification_fingerprint !==
      expectedFingerprints.specificationFingerprint ||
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
    status: "unconfirmed",
    cause: "malformed-success",
    httpStatus,
    message: "The API response could not be verified, so acceptance is unconfirmed. Retry the same submission."
  };
}
