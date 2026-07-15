import { parseJsonWithUniqueObjectNames } from "../protocol/strict-json";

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
import { executeSignedJsonFetch } from "./signed-fetch-transport";
import {
  malformedSignedReadFailure,
  mapSignedReadFailure,
  type SignedReadFailure,
  type SignedReadFailureMessages
} from "./signed-read-failure";

export type { JobReadPath } from "./contract";

export type SignedJobReadRequest = {
  method: "GET";
  url: string;
  expectedApiOrigin: string;
  headers: Record<string, string>;
  signal: AbortSignal;
};

export type JobReadSuccess = {
  schemaId: typeof JOB_READ_RESPONSE_SCHEMA_ID;
  job: JobSnapshot;
};

export type JobReadResult =
  | { status: "success"; httpStatus: 200; response: JobReadSuccess }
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
  const { jobRef } = parseJobReadRequestUrl(request.url);
  const result = await executeSignedJsonFetch(
    request,
    operation.method,
    operation.maxResponseBytes,
    fetchImpl
  );
  if (result.kind !== "response") {
    return mapSignedReadFailure(result, FAILURE_MESSAGES);
  }
  return decodeJobReadSuccess(result.httpStatus, result.bodyText, jobRef);
}

function decodeJobReadSuccess(
  httpStatus: number,
  bodyText: string,
  expectedJobRef: JobRef
): JobReadResult {
  try {
    if (httpStatus !== 200) return malformedSuccess(httpStatus);
    const value = parseJsonWithUniqueObjectNames(bodyText);
    if (
      !isRecord(value) ||
      !hasExactKeys(value, JOB_READ_RESPONSE_KEYS) ||
      value.schema_id !== JOB_READ_RESPONSE_SCHEMA_ID
    ) {
      return malformedSuccess(httpStatus);
    }
    const job = parseJobSnapshot(value.job);
    if (job === undefined || job.jobRef !== expectedJobRef) {
      return malformedSuccess(httpStatus);
    }
    return {
      status: "success",
      httpStatus,
      response: { schemaId: JOB_READ_RESPONSE_SCHEMA_ID, job }
    };
  } catch {
    return malformedSuccess(httpStatus);
  }
}

function malformedSuccess(httpStatus: number): JobReadResult {
  return malformedSignedReadFailure(
    httpStatus,
    FAILURE_MESSAGES.malformedResponseTitle
  );
}
