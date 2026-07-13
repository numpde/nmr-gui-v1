import type { ApiProblem } from "../problem/problem-response";

import type { ApiClient } from "./client";
import { isAuthStatus, isLikelyClockSkew } from "./api-problem-classification";
import {
  canonicalBase64DecodedByteLength,
  isAnalysisResultRef,
  isPublicNonEmptyText,
  isResourceRef,
  isSha256Fingerprint
} from "./api-scalars";
import { hasExactKeys, isRecord } from "./api-response-shape";
import {
  buildJobAnalysisResultReadPath,
  JOB_ANALYSIS_RESULT_READ_RESPONSE_KEYS,
  JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA_ID,
  type JobAnalysisResultReadPath
} from "./contract";
import { isPublicDateTimeString } from "./public-date-time";
import { executeSignedFetch } from "./signed-fetch-transport";

export type { JobAnalysisResultReadPath } from "./contract";

export type SignedJobAnalysisResultReadRequest = {
  method: "GET";
  url: string;
  headers: Record<string, string>;
  signal: AbortSignal;
};

export type ExpectedAnalysisResultRead = {
  jobRef: string;
  analysisResultRef: string;
  resultSchemaId: string;
  resultFingerprint: string;
  resultByteLength: number;
  createdAt: string;
};

export type JobAnalysisResultReadSuccess = ExpectedAnalysisResultRead & {
  schemaId: typeof JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA_ID;
  canonicalResultBytes: Uint8Array;
};

export type JobAnalysisResultReadResult =
  | {
      status: "success";
      httpStatus: number;
      response: JobAnalysisResultReadSuccess;
    }
  | { status: "auth-failure"; httpStatus: number; problem: ApiProblem }
  | { status: "clock-skew"; httpStatus: number; problem: ApiProblem }
  | { status: "problem"; httpStatus: number; problem: ApiProblem }
  | { status: "malformed-success"; httpStatus: number; problem: ApiProblem }
  | { status: "timeout"; message: string }
  | { status: "response-too-large"; httpStatus: number; message: string }
  | { status: "network-error"; message: string };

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
  const requestScope = readScopeFromSignedRequest(request.url);
  if (
    requestScope.jobRef !== expected.jobRef ||
    requestScope.analysisResultRef !== expected.analysisResultRef
  ) {
    throw new Error(
      "Selected AnalysisResult metadata must match the signed read request scope."
    );
  }
  const result = await executeSignedFetch(request, fetchImpl);
  if (result.kind === "response") {
    return decodeSuccess(result.httpStatus, result.bodyText, expected);
  }
  if (result.kind === "malformed-response") {
    return malformedSuccess(result.httpStatus);
  }
  if (result.kind === "timeout") {
    return {
      status: "timeout",
      message: "Job-analysis-result-read request timed out."
    };
  }
  if (result.kind === "response-too-large") {
    return {
      status: "response-too-large",
      httpStatus: result.httpStatus,
      message: "Job-analysis-result-read response exceeded the client limit."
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
    status: "network-error",
    message: "Job-analysis-result-read request failed."
  };
}

function readScopeFromSignedRequest(url: string): {
  jobRef: string;
  analysisResultRef: string;
} {
  const parsed = new URL(url);
  const match =
    /^\/v1\/jobs\/([^/]+)\/analysis-results\/([^/]+)$/.exec(parsed.pathname);
  const jobRef = literalPathSegment(match?.[1]);
  const analysisResultRef = literalPathSegment(match?.[2]);
  if (
    parsed.search !== "" ||
    parsed.hash !== "" ||
    !isResourceRef(jobRef) ||
    !isAnalysisResultRef(analysisResultRef)
  ) {
    throw new Error(
      "Signed Job-analysis-result-read request must contain valid literal result path scope."
    );
  }
  return { jobRef, analysisResultRef };
}

function literalPathSegment(value: string | undefined): string | undefined {
  return value === undefined || value.includes("%") ? undefined : value;
}

async function decodeSuccess(
  httpStatus: number,
  bodyText: string,
  expected: ExpectedAnalysisResultRead
): Promise<JobAnalysisResultReadResult> {
  try {
    if (httpStatus !== 200) return malformedSuccess(httpStatus);
    const value: unknown = JSON.parse(bodyText);
    if (
      !isRecord(value) ||
      !hasExactKeys(value, JOB_ANALYSIS_RESULT_READ_RESPONSE_KEYS) ||
      value.schema_id !== JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA_ID ||
      !isResourceRef(value.job_ref) ||
      value.job_ref !== expected.jobRef ||
      !isAnalysisResultRef(value.analysis_result_ref) ||
      value.analysis_result_ref !== expected.analysisResultRef ||
      !isPublicNonEmptyText(value.result_schema_id) ||
      value.result_schema_id !== expected.resultSchemaId ||
      !isSha256Fingerprint(value.result_fingerprint) ||
      value.result_fingerprint !== expected.resultFingerprint ||
      !Number.isSafeInteger(value.result_byte_length) ||
      (value.result_byte_length as number) < 1 ||
      value.result_byte_length !== expected.resultByteLength ||
      !isPublicDateTimeString(value.created_at) ||
      value.created_at !== expected.createdAt
    ) {
      return malformedSuccess(httpStatus);
    }
    const decodedLength = canonicalBase64DecodedByteLength(
      value.canonical_result_base64
    );
    if (decodedLength !== value.result_byte_length) {
      return malformedSuccess(httpStatus);
    }
    const canonicalResultBytes = decodeCanonicalBase64(
      value.canonical_result_base64 as string
    );
    const fingerprint = await sha256Fingerprint(canonicalResultBytes);
    if (fingerprint !== value.result_fingerprint) {
      return malformedSuccess(httpStatus);
    }
    return {
      status: "success",
      httpStatus,
      response: {
        schemaId: JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA_ID,
        jobRef: value.job_ref,
        analysisResultRef: value.analysis_result_ref,
        resultSchemaId: value.result_schema_id,
        resultFingerprint: value.result_fingerprint,
        resultByteLength: value.result_byte_length as number,
        createdAt: value.created_at,
        canonicalResultBytes
      }
    };
  } catch {
    return malformedSuccess(httpStatus);
  }
}

function decodeCanonicalBase64(value: string): Uint8Array {
  const decoded = globalThis.atob(value);
  return Uint8Array.from(decoded, (character) => character.charCodeAt(0));
}

async function sha256Fingerprint(value: Uint8Array): Promise<string> {
  const digestInput = new Uint8Array(value.byteLength);
  digestInput.set(value);
  const digest = await globalThis.crypto.subtle.digest(
    "SHA-256",
    digestInput.buffer
  );
  const hex = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");
  return `sha256:${hex}`;
}

function malformedSuccess(httpStatus: number): JobAnalysisResultReadResult {
  return {
    status: "malformed-success",
    httpStatus,
    problem: {
      status: httpStatus,
      title: "Malformed job-analysis-result-read response"
    }
  };
}
