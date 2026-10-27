import {
  isVerifiedMutationRejection,
  problemResponseEvidence,
  type ProblemResponseEvidence
} from "./problem-response";
import {
  DuplicateJsonObjectNameError,
  parseJsonWithUniqueObjectNames,
  tryParseJsonWithUniqueObjectNames
} from "../protocol/strict-json";
import { utf8ByteLength } from "../protocol/unicode";

import type { ApiClient } from "./client";
import { operation as generatedOperation } from "../generated/nmr-api/operation-jobCreate";
import {
  createMutationExecutionContract,
  pairedJsonSuccesses
} from "./public-operation-contract";
import {
  jobSpecificationErrorKind,
  jobSpecificationFingerprint,
  type JobSpecification
} from "./job-specification";
import { isAnalysisKindRef, type AnalysisKindRef } from "./analysis-kind-ref";
import { type JobRef } from "./job-ref";
import { isOperationRef, type OperationRef } from "./operation-ref";
import { isPrincipalRef, type PrincipalRef } from "./principal-ref";
import { isProjectRef, type ProjectRef } from "./project-ref";
import { jobDescriptionErrorKind, type JobDescription } from "./job-description";
import { RequestInputError } from "./request-input-error";
import {
  executeSignedJsonFetch,
  type SignedPostRequest
} from "./signed-fetch-transport";
import { Sha256FingerprintUnavailableError, type Sha256Fingerprint } from "./sha256-fingerprint";

export const JOB_CREATE_RESPONSE_SCHEMA_ID = generatedOperation.responseSchemaId;
export const JOB_CREATE_REQUEST_SCHEMA_ID = generatedOperation.requestSchema.schemaId;
const execution = createMutationExecutionContract(generatedOperation);
export const JOB_CREATE_OPERATION = execution.operation;
export const isDefinitiveJobCreateRejectionStatus =
  execution.isDefinitiveRejectionStatus;
const operation = JOB_CREATE_OPERATION;
const [replayedSuccess, createdSuccess] = pairedJsonSuccesses(generatedOperation);

export type JobCreateRequestBody = {
  operationRef: OperationRef;
  projectRef: ProjectRef;
  analysisKindRef: AnalysisKindRef;
  description: JobDescription;
  specification: JobSpecification;
};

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

export function buildJobCreatePath(): `/${string}` {
  return generatedOperation.pathTemplate as `/${string}`;
}

export function buildJobCreateBody(body: JobCreateRequestBody): string {
  if (!isOperationRef(body.operationRef)) {
    throw new RequestInputError({ code: "job-create-operation-ref-invalid" });
  }
  if (!isProjectRef(body.projectRef)) {
    throw new RequestInputError({ code: "job-create-project-ref-invalid" });
  }
  if (!isAnalysisKindRef(body.analysisKindRef)) {
    throw new RequestInputError({ code: "job-create-analysis-kind-invalid" });
  }
  const descriptionError = jobDescriptionErrorKind(body.description);
  if (descriptionError !== null) {
    throw new RequestInputError({ code: "job-create-description-invalid", reason: descriptionError });
  }
  const specification = requireJobCreateSpecification(body.specification);
  const wire = {
    operation_ref: body.operationRef,
    project_ref: body.projectRef,
    analysis_kind_ref: body.analysisKindRef,
    description: body.description,
    specification,
    state: "closed" as const
  };
  if (!generatedOperation.request.validate(wire)) {
    throw new Error("Job-create request does not match the generated request contract.");
  }
  const bodyText = JSON.stringify(wire);
  assertJobCreateBodyBudget(bodyText);
  return bodyText;
}

export function parseJobCreateBody(bodyText: string): JobCreateRequestBody {
  assertJobCreateBodyBudget(bodyText);
  let value: unknown;
  try {
    value = parseJsonWithUniqueObjectNames(bodyText);
  } catch (error) {
    if (error instanceof DuplicateJsonObjectNameError) {
      throw new Error("Signed Job-create request body must not contain duplicate object names.");
    }
    if (error instanceof SyntaxError) {
      throw new Error("Signed Job-create request body must be valid JSON.");
    }
    throw error;
  }
  if (!generatedOperation.request.validate(value)) {
    throw new Error("Signed Job-create request body must match JobCreateRequestV1.");
  }
  if (value.state !== "closed") {
    throw new Error("Signed Job-create request body must explicitly create a Closed Job.");
  }
  return {
    operationRef: value.operation_ref as OperationRef,
    projectRef: value.project_ref as ProjectRef,
    analysisKindRef: value.analysis_kind_ref as AnalysisKindRef,
    description: value.description as JobDescription,
    specification: value.specification as JobSpecification
  };
}

export function requireJobCreateSpecification(value: unknown): JobSpecification {
  const reason = jobSpecificationErrorKind(value);
  if (reason !== null) {
    throw new RequestInputError({ code: "job-create-specification-invalid", reason });
  }
  return value as JobSpecification;
}

function assertJobCreateBodyBudget(bodyText: string): void {
  if (utf8ByteLength(bodyText) > generatedOperation.maxRequestBodyBytes) {
    throw new RequestInputError({ code: "job-create-body-too-large" });
  }
}

export async function runJobCreate(
  request: SignedJobCreateRequest,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<JobCreateResult> {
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
      /**
       * @displayWhen Job submission reaches the transport timeout without a response.
       * @evidence The signed request may have reached the API; retry preserves the same operation and submission identity.
       */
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
    if (isVerifiedMutationRejection(result, execution.isDefinitiveRejectionStatus)) {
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
    /**
     * @displayWhen The submission connection fails without an authoritative response.
     * @evidence No response proves rejection or creation; the original operation identity makes a retry target the same submission.
     */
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
  const success = httpStatus === replayedSuccess.status
    ? replayedSuccess
    : httpStatus === createdSuccess.status
      ? createdSuccess
      : undefined;
  if (success === undefined) {
    return malformedSuccess(httpStatus);
  }
  const parsed = tryParseJsonWithUniqueObjectNames(bodyText);
  if (!parsed.ok) return malformedSuccess(httpStatus);
  const response = parseJobCreateResponse(
    success.status,
    parsed.value,
    success.validate,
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
      return responseProcessingFailure(success.status);
    }
    throw error;
  }
  if (
    response.specificationFingerprint !== expectedSpecificationFingerprint
  ) return malformedSuccess(success.status);
  return Object.freeze({ status: "committed", httpStatus: success.status, response });
}

function parseJobCreateResponse(
  httpStatus: 200 | 201,
  value: unknown,
  validate: (value: unknown) => value is {
    submitter_ref: unknown;
    operation_ref: unknown;
    project_ref: unknown;
    analysis_kind_ref: unknown;
    replayed: unknown;
    created_at: string;
    job_ref: unknown;
    request_fingerprint: unknown;
    specification_fingerprint: unknown;
  },
  expectedIdentifiers: Pick<
    JobCreateRequestBody,
    "operationRef" | "projectRef" | "analysisKindRef"
  >,
  expectedActorRef: PrincipalRef
): JobCreateSuccess | undefined {
  if (
    !validate(value) ||
    value.submitter_ref !== expectedActorRef ||
    value.operation_ref !== expectedIdentifiers.operationRef ||
    value.project_ref !== expectedIdentifiers.projectRef ||
    value.analysis_kind_ref !== expectedIdentifiers.analysisKindRef ||
    value.replayed !== (httpStatus === replayedSuccess.status)
  ) {
    return undefined;
  }
  return Object.freeze({
    schemaId: JOB_CREATE_RESPONSE_SCHEMA_ID,
    submitterRef: expectedActorRef,
    analysisKindRef: expectedIdentifiers.analysisKindRef,
    createdAt: value.created_at,
    jobRef: value.job_ref as JobRef,
    operationRef: expectedIdentifiers.operationRef,
    projectRef: expectedIdentifiers.projectRef,
    replayed: value.replayed,
    requestFingerprint: value.request_fingerprint as Sha256Fingerprint,
    specificationFingerprint: value.specification_fingerprint as Sha256Fingerprint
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
