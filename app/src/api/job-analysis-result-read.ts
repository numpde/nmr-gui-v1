import {
  canonicalBase64Bytes,
  parseCanonicalBase64,
  type CanonicalBase64
} from "../protocol/canonical-base64";
import { tryParseJsonWithUniqueObjectNames } from "../protocol/strict-json";

import type { ApiClient } from "./client";
import type { ResultSchemaId } from "./result-schema-id";
import { isAnalysisResultRef, type AnalysisResultRef } from "./analysis-result-ref";
import { operation as generatedOperation } from "../generated/nmr-api/operation-jobAnalysisResultRead";
import { apiOperation, singleJsonSuccess } from "./public-operation-contract";
import { parseLiteralPathParameter } from "./literal-path-parameter";
import {
  executeSignedJsonFetch,
  type SignedGetRequest
} from "./signed-fetch-transport";
import {
  malformedSignedReadFailure,
  mapSignedReadFailure,
  signedReadResponseProcessingFailure,
  type SignedReadFailure,
  type SignedReadResponseProcessingFailure,
  type SignedReadFailureMessages
} from "./signed-read-failure";
import {
  sha256Fingerprint,
  Sha256FingerprintUnavailableError,
  type Sha256Fingerprint
} from "./sha256-fingerprint";
import { isJobRef, requireJobRef, type JobRef } from "./job-ref";
import type { ExecutionAttemptRef } from "./execution-attempt-ref";
import type { ProviderRef } from "./provider-ref";

export type JobAnalysisResultReadPath = {
  jobRef: JobRef;
  analysisResultRef: AnalysisResultRef;
};
export const JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA_ID = generatedOperation.responseSchemaId;
export const JOB_ANALYSIS_RESULT_READ_OPERATION = apiOperation(generatedOperation);
const operation = JOB_ANALYSIS_RESULT_READ_OPERATION;
const generatedSuccess = singleJsonSuccess(generatedOperation);

export type SignedJobAnalysisResultReadRequest = SignedGetRequest;

export type JobAnalysisResultReadSuccess = Readonly<{
  schemaId: typeof JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA_ID;
  jobRef: JobRef;
  analysisResultRef: AnalysisResultRef;
  executionAttemptRef: ExecutionAttemptRef;
  providerRef: ProviderRef;
  resultSchemaId: ResultSchemaId;
  resultFingerprint: Sha256Fingerprint;
  resultByteLength: number;
  createdAt: string;
  canonicalResultBase64: CanonicalBase64;
}>;

export type JobAnalysisResultReadResult =
  | {
      status: "success";
      httpStatus: 200;
      response: JobAnalysisResultReadSuccess;
    }
  | SignedReadResponseProcessingFailure
  | SignedReadFailure;

const FAILURE_MESSAGES = {
  malformedResponseTitle: "Malformed job-analysis-result-read response",
  timeout: "Job-analysis-result-read request timed out.",
  responseTooLarge:
    "Job-analysis-result-read response exceeded the client limit.",
  networkError: "Job-analysis-result-read request failed."
} satisfies SignedReadFailureMessages;

export function buildJobAnalysisResultReadUrl(
  apiClient: ApiClient,
  path: JobAnalysisResultReadPath
): string {
  return apiClient.url(buildJobAnalysisResultReadPath(path));
}

export function buildJobAnalysisResultReadPath(
  input: JobAnalysisResultReadPath
): `/${string}` {
  const jobRef = requireJobRef("Job reference", input.jobRef);
  if (!isAnalysisResultRef(input.analysisResultRef)) {
    throw new Error("Analysis-result reference is required for the job-analysis-result-read path.");
  }
  return generatedOperation.pathTemplate
    .replace("{job_ref}", jobRef)
    .replace("{analysis_result_ref}", input.analysisResultRef) as `/${string}`;
}

export function parseJobAnalysisResultReadRequestUrl(
  url: string
): JobAnalysisResultReadPath {
  const parsed = new URL(url);
  const marker = "/{analysis_result_ref}";
  const collectionTemplate = generatedOperation.pathTemplate.slice(0, -marker.length);
  const separator = parsed.pathname.lastIndexOf("/");
  const collectionPath = parsed.pathname.slice(0, separator);
  const analysisResultRef = parsed.pathname.slice(separator + 1);
  const jobRef = parseLiteralPathParameter(
    collectionPath, collectionTemplate, "{job_ref}", isJobRef
  );
  if (!generatedOperation.pathTemplate.endsWith(marker) || parsed.search !== "" ||
    parsed.hash !== "" || jobRef === undefined || analysisResultRef.includes("%") ||
    !isAnalysisResultRef(analysisResultRef) ||
    parsed.pathname !== generatedOperation.pathTemplate
      .replace("{job_ref}", jobRef)
      .replace("{analysis_result_ref}", analysisResultRef)) {
    throw new Error("Signed Job-analysis-result-read request must contain valid literal result path scope.");
  }
  return { jobRef, analysisResultRef };
}

export async function runJobAnalysisResultRead(
  request: SignedJobAnalysisResultReadRequest,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<JobAnalysisResultReadResult> {
  const requestScope = parseJobAnalysisResultReadRequestUrl(request.signedRequest.url);
  const result = await executeSignedJsonFetch(
    request,
    operation,
    fetchImpl
  );
  if (result.kind === "response") {
    return decodeSuccess(result.httpStatus, result.bodyText, requestScope);
  }
  return mapSignedReadFailure(result, FAILURE_MESSAGES);
}

async function decodeSuccess(
  httpStatus: number,
  bodyText: string,
  requestScope: JobAnalysisResultReadPath
): Promise<JobAnalysisResultReadResult> {
  if (httpStatus !== generatedSuccess.status) return malformedSuccess(httpStatus);
  const parsed = tryParseJsonWithUniqueObjectNames(bodyText);
  if (!parsed.ok) return malformedSuccess(httpStatus);
  const value = parsed.value;
  if (
    !generatedSuccess.validate(value) ||
    value.job_ref !== requestScope.jobRef ||
    value.analysis_result_ref !== requestScope.analysisResultRef
  ) {
    return malformedSuccess(httpStatus);
  }
  const canonicalResult = parseCanonicalBase64(
    value.canonical_result_base64
  );
  if (canonicalResult?.decodedByteLength !== value.result_byte_length) {
    return malformedSuccess(httpStatus);
  }
  let canonicalResultBytes: Uint8Array;
  let fingerprint: Sha256Fingerprint;
  try {
    canonicalResultBytes = canonicalBase64Bytes(canonicalResult);
    fingerprint = await sha256Fingerprint(canonicalResultBytes);
  } catch (error) {
    if (error instanceof Sha256FingerprintUnavailableError) {
      return signedReadResponseProcessingFailure(
        "This client could not verify the selected result fingerprint. Retry the result read."
      );
    }
    throw error;
  }
  if (fingerprint !== value.result_fingerprint) {
    return malformedSuccess(httpStatus);
  }
  return Object.freeze({
    status: "success",
    httpStatus,
    response: Object.freeze({
      schemaId: JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA_ID,
      jobRef: requestScope.jobRef,
      analysisResultRef: requestScope.analysisResultRef,
      executionAttemptRef: value.execution_attempt_ref as ExecutionAttemptRef,
      providerRef: value.provider_ref as ProviderRef,
      resultSchemaId: value.result_schema_id as ResultSchemaId,
      resultFingerprint: value.result_fingerprint as Sha256Fingerprint,
      resultByteLength: value.result_byte_length,
      createdAt: value.created_at,
      canonicalResultBase64: canonicalResult
    })
  });
}

function malformedSuccess(httpStatus: number): JobAnalysisResultReadResult {
  return malformedSignedReadFailure(httpStatus, FAILURE_MESSAGES.malformedResponseTitle);
}
