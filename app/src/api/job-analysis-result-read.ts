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
import type { AnalysisResultRef } from "./analysis-result-ref";
import {
  buildJobAnalysisResultReadPath,
  getAnalysisResultMaxBytes,
  getJobAnalysisResultReadOperation,
  JOB_ANALYSIS_RESULT_READ_RESPONSE_KEYS,
  JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA_ID,
  parseJobAnalysisResultReadRequestUrl,
  type JobAnalysisResultReadPath
} from "./contract";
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
import type { JobRef } from "./job-ref";
import {
  isExecutionAttemptRef,
  type ExecutionAttemptRef
} from "./execution-attempt-ref";
import { isProviderRef, type ProviderRef } from "./provider-ref";
import { isPublicDateTimeString } from "./public-date-time";

export type { JobAnalysisResultReadPath } from "./contract";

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

export async function runJobAnalysisResultRead(
  request: SignedJobAnalysisResultReadRequest,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<JobAnalysisResultReadResult> {
  const operation = getJobAnalysisResultReadOperation();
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
  if (httpStatus !== 200) return malformedSuccess(httpStatus);
  const parsed = tryParseJsonWithUniqueObjectNames(bodyText);
  if (!parsed.ok) return malformedSuccess(httpStatus);
  const value = parsed.value;
  const maxResultBytes = getAnalysisResultMaxBytes();
  if (
    !isRecord(value) ||
    !hasExactKeys(value, JOB_ANALYSIS_RESULT_READ_RESPONSE_KEYS) ||
    value.schema_id !== JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA_ID ||
    value.job_ref !== requestScope.jobRef ||
    value.analysis_result_ref !== requestScope.analysisResultRef ||
    !isExecutionAttemptRef(value.execution_attempt_ref) ||
    !isProviderRef(value.provider_ref) ||
    !isResultSchemaId(value.result_schema_id) ||
    !isSha256Fingerprint(value.result_fingerprint) ||
    !isSafeIntegerInRange(value.result_byte_length, 1, maxResultBytes) ||
    !isPublicDateTimeString(value.created_at)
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
      executionAttemptRef: value.execution_attempt_ref,
      providerRef: value.provider_ref,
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
