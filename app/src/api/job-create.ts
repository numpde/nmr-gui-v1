import {
  problemResponseEvidence,
  type ProblemResponseEvidence
} from "./problem-response";
import { tryParseJsonWithUniqueObjectNames } from "../protocol/strict-json";

import type { ApiClient } from "./client";
import {
  hasExactKeys,
  isRecord
} from "../protocol/object-shape";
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
import { jobSpecificationFingerprint } from "./job-specification";
import {
  isAnalysisKindRef,
  type AnalysisKindRef
} from "./analysis-kind-ref";
import { isPublicDateTimeString } from "./public-date-time";
import { isJobRef, type JobRef } from "./job-ref";
import { isOperationRef, type OperationRef } from "./operation-ref";
import { isPrincipalRef, type PrincipalRef } from "./principal-ref";
import { isProjectRef, type ProjectRef } from "./project-ref";
import {
  executeSignedJsonFetch,
  type SignedPostRequest
} from "./signed-fetch-transport";
import {
  isSha256Fingerprint,
  Sha256FingerprintUnavailableError,
  type Sha256Fingerprint
} from "./sha256-fingerprint";

export type SignedJobCreateRequest = SignedPostRequest & {
  expectedActorRef: string;
};

export type JobCreateSuccess = Readonly<{
  schemaId: typeof JOB_CREATE_RESPONSE_SCHEMA_ID;
  actorRef: PrincipalRef;
  analysisKindRef: AnalysisKindRef;
  createdAt: string;
  jobRef: JobRef;
  operationRef: OperationRef;
  projectRef: ProjectRef;
  replayed: boolean;
  requestFingerprint: Sha256Fingerprint;
  specificationFingerprint: Sha256Fingerprint;
}>;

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
      cause: "response-too-large" | "malformed-success";
      httpStatus: number;
      message: string;
    }
  | {
      status: "unconfirmed";
      cause: "response-processing-failure";
      httpStatus: 200 | 201;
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
  const expectedActorRef = request.expectedActorRef;
  const result = await executeSignedJsonFetch(
    request,
    operation,
    fetchImpl
  );
  if (result.kind === "response") {
    return await decodeJobCreateSuccess(
      result.httpStatus,
      result.bodyText,
      expectedRequest,
      expectedActorRef
    );
  }
  if (result.kind === "malformed-response") {
    return malformedTransportSuccess(result.httpStatus, result.reason);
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
  if (!isPrincipalRef(request.expectedActorRef)) {
    throw new Error("Signed Job-create request must identify its expected actor.");
  }
  const parsedUrl = new URL(request.signedRequest.url);
  if (
    parsedUrl.pathname !== buildJobCreatePath() ||
    parsedUrl.search !== "" ||
    parsedUrl.hash !== ""
  ) {
    throw new Error("Signed Job-create request must target the Job-create route.");
  }
  return parseJobCreateBody(request.signedRequest.body);
}

async function decodeJobCreateSuccess(
  httpStatus: number,
  bodyText: string,
  expectedRequest: JobCreateRequestBody,
  expectedActorRef: string
): Promise<JobCreateResult> {
  if (httpStatus !== 200 && httpStatus !== 201) {
    return malformedSuccess(httpStatus);
  }
  const parsed = tryParseJsonWithUniqueObjectNames(bodyText);
  if (!parsed.ok) return malformedSuccess(httpStatus);
  const response = parseJobCreateResponse(
    httpStatus,
    parsed.value,
    expectedRequest,
    expectedActorRef
  );
  if (response === undefined) return malformedSuccess(httpStatus);
  // OpenAPI no longer publishes the request-fingerprint algorithm. The
  // specification fingerprint is the only receipt identity the GUI can derive.
  let expectedSpecificationFingerprint: Sha256Fingerprint;
  try {
    expectedSpecificationFingerprint =
      await jobSpecificationFingerprint(expectedRequest.specification);
  } catch (error) {
    if (error instanceof Sha256FingerprintUnavailableError) {
      return responseProcessingFailure(httpStatus);
    }
    throw error;
  }
  if (
    response.specificationFingerprint !== expectedSpecificationFingerprint
  ) return malformedSuccess(httpStatus);
  return Object.freeze({ status: "committed", httpStatus, response });
}

function parseJobCreateResponse(
  httpStatus: 200 | 201,
  value: unknown,
  expectedIdentifiers: Pick<
    JobCreateRequestBody,
    "jobRef" | "operationRef" | "projectRef" | "analysisKindRef"
  >,
  expectedActorRef: string
): JobCreateSuccess | undefined {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, JOB_CREATE_RESPONSE_KEYS) ||
    value.schema_id !== JOB_CREATE_RESPONSE_SCHEMA_ID ||
    value.actor_ref !== expectedActorRef ||
    !isPrincipalRef(value.actor_ref) ||
    !isAnalysisKindRef(value.analysis_kind_ref) ||
    !isJobRef(value.job_ref) ||
    !isOperationRef(value.operation_ref) ||
    !isProjectRef(value.project_ref) ||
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
  return Object.freeze({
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
  });
}

function malformedSuccess(httpStatus: number): JobCreateResult {
  return {
    status: "unconfirmed",
    cause: "malformed-success",
    httpStatus,
    message: "The API response could not be verified, so acceptance is unconfirmed. Retry the same submission."
  };
}

function malformedTransportSuccess(
  httpStatus: number,
  reason:
    | "content-type"
    | "invalid-utf8"
    | "cache-control"
    | "nmr-api-topology"
): JobCreateResult {
  const detail = reason === "content-type"
    ? "the receipt was not labelled as JSON"
    : reason === "invalid-utf8"
      ? "the receipt body was not valid UTF-8"
      : reason === "cache-control"
        ? "the receipt did not declare Cache-Control: no-store"
        : "the receipt did not identify a valid routed API topology";
  return {
    status: "unconfirmed",
    cause: "malformed-success",
    httpStatus,
    message:
      `The API returned HTTP ${httpStatus}, but ${detail}; acceptance is unconfirmed. Retry the same submission.`
  };
}

function responseProcessingFailure(
  httpStatus: 200 | 201
): JobCreateResult {
  return {
    status: "unconfirmed",
    cause: "response-processing-failure",
    httpStatus,
    message:
      "This client could not verify the Job-create receipt, so acceptance is unconfirmed. Retry the same submission."
  };
}
