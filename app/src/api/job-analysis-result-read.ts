import {
  canonicalBase64Bytes,
  parseCanonicalBase64,
  type CanonicalBase64
} from "../protocol/canonical-base64";
import { hasExactKeys, isRecord } from "../protocol/object-shape";
import { tryParseJsonWithUniqueObjectNames } from "../protocol/strict-json";

import type { ApiClient } from "./client";
import {
  isSafeIntegerInRange
} from "./api-scalars";
import { isResultSchemaId, type ResultSchemaId } from "./result-schema-id";
import {
  isAnalysisResultRef,
  type AnalysisResultRef
} from "./analysis-result-ref";
import {
  buildJobAnalysisResultReadPath,
  getAnalysisResultMaxBytes,
  getJobAnalysisResultReadOperation,
  JOB_ANALYSIS_RESULT_READ_RESPONSE_KEYS,
  JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA_ID,
  parseJobAnalysisResultReadRequestUrl,
  type JobAnalysisResultReadPath
} from "./contract";
import { isPublicDateTimeString } from "./public-date-time";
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
  isSha256Fingerprint,
  sha256Fingerprint,
  Sha256FingerprintUnavailableError,
  type Sha256Fingerprint
} from "./sha256-fingerprint";
import { isJobRef, type JobRef } from "./job-ref";
import {
  isExecutionAttemptRef,
  type ExecutionAttemptRef
} from "./execution-attempt-ref";

export type { JobAnalysisResultReadPath } from "./contract";

export type SignedJobAnalysisResultReadRequest = SignedGetRequest;

// The API derives result identity. The client preserves its disclosed origin
// attempt and requires a direct read to match the metadata selected from a list.
export type ExpectedAnalysisResultRead = Readonly<{
  jobRef: JobRef;
  analysisResultRef: AnalysisResultRef;
  executionAttemptRef: ExecutionAttemptRef;
  resultSchemaId: ResultSchemaId;
  resultFingerprint: Sha256Fingerprint;
  resultByteLength: number;
  createdAt: string;
}>;

export type JobAnalysisResultReadSuccess = Readonly<ExpectedAnalysisResultRead & {
  schemaId: typeof JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA_ID;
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

export async function runJobAnalysisResultRead(
  request: SignedJobAnalysisResultReadRequest,
  expected: ExpectedAnalysisResultRead,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<JobAnalysisResultReadResult> {
  const operation = getJobAnalysisResultReadOperation();
  const requestScope = parseJobAnalysisResultReadRequestUrl(request.signedRequest.url);
  const expectedResult = Object.freeze({ ...expected });
  if (
    requestScope.jobRef !== expectedResult.jobRef ||
    requestScope.analysisResultRef !== expectedResult.analysisResultRef
  ) {
    throw new Error(
      "Selected AnalysisResult metadata must match the signed read request scope."
    );
  }
  const result = await executeSignedJsonFetch(
    request,
    operation,
    fetchImpl
  );
  if (result.kind === "response") {
    return decodeSuccess(result.httpStatus, result.bodyText, expectedResult);
  }
  return mapSignedReadFailure(result, FAILURE_MESSAGES);
}

async function decodeSuccess(
  httpStatus: number,
  bodyText: string,
  expected: ExpectedAnalysisResultRead
): Promise<JobAnalysisResultReadResult> {
  if (httpStatus !== 200) return malformedSuccess(httpStatus);
  const parsed = tryParseJsonWithUniqueObjectNames(bodyText);
  if (!parsed.ok) return malformedSuccess(httpStatus);
  const value = parsed.value;
  const maxResultBytes = getAnalysisResultMaxBytes();
  if (
    !isRecord(value) ||
    !hasExactKeys(value, JOB_ANALYSIS_RESULT_READ_RESPONSE_KEYS) ||
    value.schema_id !== JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA_ID ||
    !isJobRef(value.job_ref) ||
    value.job_ref !== expected.jobRef ||
    !isAnalysisResultRef(value.analysis_result_ref) ||
    value.analysis_result_ref !== expected.analysisResultRef ||
    !isExecutionAttemptRef(value.execution_attempt_ref) ||
    value.execution_attempt_ref !== expected.executionAttemptRef ||
    !isResultSchemaId(value.result_schema_id) ||
    value.result_schema_id !== expected.resultSchemaId ||
    !isSha256Fingerprint(value.result_fingerprint) ||
    value.result_fingerprint !== expected.resultFingerprint ||
    !isSafeIntegerInRange(value.result_byte_length, 1, maxResultBytes) ||
    value.result_byte_length !== expected.resultByteLength ||
    !isPublicDateTimeString(value.created_at) ||
    value.created_at !== expected.createdAt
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
      jobRef: value.job_ref,
      analysisResultRef: value.analysis_result_ref,
      executionAttemptRef: value.execution_attempt_ref,
      resultSchemaId: value.result_schema_id,
      resultFingerprint: value.result_fingerprint,
      resultByteLength: value.result_byte_length,
      createdAt: value.created_at,
      canonicalResultBase64: canonicalResult
    })
  });
}

function malformedSuccess(httpStatus: number): JobAnalysisResultReadResult {
  return malformedSignedReadFailure(httpStatus, FAILURE_MESSAGES.malformedResponseTitle);
}
