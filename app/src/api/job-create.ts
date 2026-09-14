import {
  isVerifiedMutationRejection,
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
import type { AnalysisKindRef } from "./analysis-kind-ref";
import { isPublicDateTimeString } from "./public-date-time";
import { isJobRef, type JobRef } from "./job-ref";
import type { OperationRef } from "./operation-ref";
import { isPrincipalRef, type PrincipalRef } from "./principal-ref";
import type { ProjectRef } from "./project-ref";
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
  submitterRef: PrincipalRef;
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
  const expected = expectedJobCreateFromSignedRequest(request);
  const result = await executeSignedJsonFetch(
    request,
    operation,
    fetchImpl
  );
  if (result.kind === "response") {
    return await decodeJobCreateSuccess(
      result.httpStatus,
      result.bodyText,
      expected.request,
      expected.actorRef
    );
  }
  if (result.kind === "malformed-response") {
    return malformedTransportSuccess(result.httpStatus, result.reason);
  }
  if (result.kind === "timeout") {
    return {
      status: "unconfirmed",
      cause: "timeout",
      message: "The API may have received the submission, but no response was received before the timeout. The Job may have been created. Retry the same submission."
    };
  }
  if (result.kind === "response-too-large") {
    return {
      status: "unconfirmed",
      cause: "response-too-large",
      httpStatus: result.httpStatus,
      message: "The submission was sent, but the response exceeded the client limit. The Job may have been created. Retry the same submission."
    };
  }
  if (result.kind === "problem") {
    const { httpStatus } = result;
    if (isVerifiedMutationRejection(result, isDefinitiveJobCreateRejectionStatus)) {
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
        "The submission was sent, but the API did not return a definitive outcome. The Job may have been created. Retry the same submission."
    };
  }
  return {
    status: "unconfirmed",
    cause: "network-error",
    message: "The API may have received the submission, but the connection failed before a response was received. The Job may have been created. Retry the same submission."
  };
}

function expectedJobCreateFromSignedRequest(
  request: SignedJobCreateRequest
): { request: JobCreateRequestBody; actorRef: PrincipalRef } {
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
  return {
    request: parseJobCreateBody(request.signedRequest.body),
    actorRef: request.expectedActorRef
  };
}

async function decodeJobCreateSuccess(
  httpStatus: number,
  bodyText: string,
  expectedRequest: JobCreateRequestBody,
  expectedActorRef: PrincipalRef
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
    "operationRef" | "projectRef" | "analysisKindRef"
  >,
  expectedActorRef: PrincipalRef
): JobCreateSuccess | undefined {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, JOB_CREATE_RESPONSE_KEYS) ||
    value.schema_id !== JOB_CREATE_RESPONSE_SCHEMA_ID ||
    value.submitter_ref !== expectedActorRef ||
    !isJobRef(value.job_ref) ||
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
    submitterRef: expectedActorRef,
    analysisKindRef: expectedIdentifiers.analysisKindRef,
    createdAt: value.created_at,
    jobRef: value.job_ref,
    operationRef: expectedIdentifiers.operationRef,
    projectRef: expectedIdentifiers.projectRef,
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
    message: "The submission was sent, but the response could not be verified. The Job may have been created. Retry the same submission."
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
      `The submission was sent and the API returned HTTP ${httpStatus}, but ${detail}. The Job may have been created. Retry the same submission.`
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
      "The submission was sent, but its receipt could not be verified. The Job may have been created. Retry the same submission."
  };
}
