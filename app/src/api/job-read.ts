import { tryParseJsonWithUniqueObjectNames } from "../protocol/strict-json";

import { hasExactKeys, isRecord } from "../protocol/object-shape";
import type { ApiClient } from "./client";
import {
  buildJobReadPath,
  getJobReadOperation,
  JOB_READ_RESPONSE_KEYS,
  JOB_READ_RESPONSE_SCHEMA_ID,
  parseJobReadRequestUrl,
  type JobReadPath
} from "./contract";
import { parseJobSnapshot, type JobSnapshot } from "./job-snapshot";
import type { JobRef } from "./job-ref";
import {
  jobSpecificationFingerprint,
  isJobSpecification,
  type JobSpecification
} from "./job-specification";
import { Sha256FingerprintUnavailableError } from "./sha256-fingerprint";
import {
  executeSignedJsonFetch,
  type SignedGetRequest
} from "./signed-fetch-transport";
import {
  malformedSignedReadFailure,
  mapSignedReadFailure,
  type SignedReadFailure,
  type SignedReadFailureMessages
} from "./signed-read-failure";

export type { JobReadPath } from "./contract";

export type SignedJobReadRequest = SignedGetRequest;

export type JobReadSuccess = Readonly<{
  schemaId: typeof JOB_READ_RESPONSE_SCHEMA_ID;
  job: JobSnapshot;
  specification: JobSpecification;
}>;

export type JobReadResult =
  | { status: "success"; httpStatus: 200; response: JobReadSuccess }
  | {
      status: "response-processing-failure";
      httpStatus: number;
      message: string;
    }
  | SignedReadFailure;

const FAILURE_MESSAGES = {
  malformedResponseTitle: "Malformed Job-read response",
  timeout: "Job-read request timed out.",
  responseTooLarge: "Job-read response exceeded the client limit.",
  networkError: "Job-read request failed."
} satisfies SignedReadFailureMessages;

export function buildJobReadUrl(apiClient: ApiClient, path: JobReadPath): string {
  return apiClient.url(buildJobReadPath(path));
}

export async function runJobRead(
  request: SignedJobReadRequest,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<JobReadResult> {
  const operation = getJobReadOperation();
  const { jobRef } = parseJobReadRequestUrl(request.signedRequest.url);
  const result = await executeSignedJsonFetch(
    request,
    operation,
    fetchImpl
  );
  if (result.kind !== "response") {
    return mapSignedReadFailure(result, FAILURE_MESSAGES);
  }
  return await decodeJobReadSuccess(result.httpStatus, result.bodyText, jobRef);
}

async function decodeJobReadSuccess(
  httpStatus: number,
  bodyText: string,
  expectedJobRef: JobRef
): Promise<JobReadResult> {
  if (httpStatus !== 200) return malformedSuccess(httpStatus);
  const parsed = tryParseJsonWithUniqueObjectNames(bodyText);
  if (!parsed.ok) return malformedSuccess(httpStatus);
  const value = parsed.value;
  if (
    !isRecord(value) ||
    !hasExactKeys(value, JOB_READ_RESPONSE_KEYS) ||
    value.schema_id !== JOB_READ_RESPONSE_SCHEMA_ID
  ) {
    return malformedSuccess(httpStatus);
  }
  const job = parseJobSnapshot(value.job);
  if (
    job === undefined ||
    job.jobRef !== expectedJobRef ||
    !isJobSpecification(value.specification)
  ) {
    return malformedSuccess(httpStatus);
  }
  let specificationFingerprint;
  try {
    specificationFingerprint = await jobSpecificationFingerprint(
      value.specification
    );
  } catch (error) {
    if (error instanceof Sha256FingerprintUnavailableError) {
      return responseProcessingFailure(httpStatus);
    }
    throw error;
  }
  if (specificationFingerprint !== job.specificationFingerprint) {
    return malformedSuccess(httpStatus);
  }
  return Object.freeze({
    status: "success",
    httpStatus,
    response: Object.freeze({
      schemaId: JOB_READ_RESPONSE_SCHEMA_ID,
      job,
      specification: value.specification
    })
  });
}

function malformedSuccess(httpStatus: number): JobReadResult {
  return malformedSignedReadFailure(
    httpStatus,
    FAILURE_MESSAGES.malformedResponseTitle
  );
}

function responseProcessingFailure(httpStatus: number): JobReadResult {
  return {
    status: "response-processing-failure",
    httpStatus,
    message:
      "This client could not verify the selected Job's analysis-input fingerprint. Try loading the analysis input again."
  };
}
