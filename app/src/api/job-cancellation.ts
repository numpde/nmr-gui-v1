import {
  isVerifiedProblemResponse,
  problemResponseEvidence,
  type ProblemResponseEvidence
} from "./problem-response";
import { tryParseJsonWithUniqueObjectNames } from "../protocol/strict-json";

import type { ApiClient } from "./client";
import {
  buildJobCancellationPath,
  getJobCancellationOperation,
  isDefinitiveJobCancellationRejectionStatus,
  JOB_CANCELLATION_RESPONSE_KEYS,
  JOB_CANCELLATION_RESPONSE_SCHEMA_ID,
  parseJobCancellationRequestUrl
} from "./contract";
import { hasExactKeys, isRecord } from "../protocol/object-shape";
import {
  admitCurrentJobSnapshot,
  parseJobSnapshot,
  type JobSnapshot
} from "./job-snapshot";
import { jobStateIsCancelled } from "./job-state";
import {
  executeSignedJsonFetch,
  type SignedBodylessPutRequest
} from "./signed-fetch-transport";
import type { JobRef } from "./job-ref";

export type SignedJobCancellationRequest = SignedBodylessPutRequest & {
  expectedJob: JobSnapshot;
};

export type JobCancellationSuccess = Readonly<{
  schemaId: typeof JOB_CANCELLATION_RESPONSE_SCHEMA_ID;
  job: JobSnapshot;
}>;

export type JobCancellationResult =
  | {
      status: "committed";
      httpStatus: 200;
      response: JobCancellationSuccess;
    }
  | ({
      status: "rejected";
      cause:
        | "invalid-request"
        | "authentication-failure"
        | "denied"
        | "request-headers-too-large"
        | "rejected";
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
  | ({
      status: "unconfirmed";
      cause: "unconfirmed-response";
      httpStatus: number;
      message: string;
    } & ProblemResponseEvidence);

export function buildJobCancellationUrl(
  apiClient: ApiClient,
  jobRef: JobRef
): string {
  return apiClient.url(buildJobCancellationPath(jobRef));
}

export async function runJobCancellation(
  request: SignedJobCancellationRequest,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<JobCancellationResult> {
  const operation = getJobCancellationOperation();
  const expectedJob = expectedCancellationFromSignedRequest(request);
  const result = await executeSignedJsonFetch(request, operation, fetchImpl);
  if (result.kind === "response") {
    return decodeJobCancellationSuccess(
      result.httpStatus,
      result.bodyText,
      expectedJob
    );
  }
  if (result.kind === "malformed-response") {
    return malformedSuccess(result.httpStatus);
  }
  if (result.kind === "timeout") {
    return {
      status: "unconfirmed",
      cause: "timeout",
      message: "The API may have received the cancellation, but no response was received before the timeout. The Job may already be cancelled."
    };
  }
  if (result.kind === "response-too-large") {
    return {
      status: "unconfirmed",
      cause: "response-too-large",
      httpStatus: result.httpStatus,
      message: "The cancellation was sent, but the response exceeded the client limit. The Job may already be cancelled."
    };
  }
  if (result.kind === "problem") {
    if (isVerifiedProblemResponse(result) && isDefinitiveJobCancellationRejectionStatus(result.httpStatus)) {
      return {
        status: "rejected",
        cause: jobCancellationRejectionCause(result.httpStatus),
        httpStatus: result.httpStatus,
        ...problemResponseEvidence(result)
      };
    }
    return {
      status: "unconfirmed",
      cause: "unconfirmed-response",
      httpStatus: result.httpStatus,
      ...problemResponseEvidence(result),
      message: "The cancellation was sent, but the API did not return a definitive outcome. The Job may already be cancelled."
    };
  }
  return {
    status: "unconfirmed",
    cause: "network-error",
    message: "The API may have received the cancellation, but the connection failed before a response was received. The Job may already be cancelled."
  };
}

function jobCancellationRejectionCause(
  httpStatus: number
): Extract<JobCancellationResult, { status: "rejected" }>["cause"] {
  switch (httpStatus) {
    case 400:
      return "invalid-request";
    case 401:
      return "authentication-failure";
    case 403:
      return "denied";
    case 431:
      return "request-headers-too-large";
    default:
      return "rejected";
  }
}

function expectedCancellationFromSignedRequest(
  request: SignedJobCancellationRequest
): JobSnapshot {
  const expectedJob = Object.freeze({ ...request.expectedJob });
  const { jobRef } = parseJobCancellationRequestUrl(request.signedRequest.url);
  if (expectedJob.jobRef !== jobRef) {
    throw new Error(
      "Signed Job-cancellation request must carry the selected Job snapshot."
    );
  }
  return expectedJob;
}

function decodeJobCancellationSuccess(
  httpStatus: number,
  bodyText: string,
  expectedJob: JobSnapshot
): JobCancellationResult {
  if (httpStatus !== 200) return malformedSuccess(httpStatus);
  const parsed = tryParseJsonWithUniqueObjectNames(bodyText);
  if (!parsed.ok) return malformedSuccess(httpStatus);
  const value = parsed.value;
  if (
    !isRecord(value) ||
    !hasExactKeys(value, JOB_CANCELLATION_RESPONSE_KEYS) ||
    value.schema_id !== JOB_CANCELLATION_RESPONSE_SCHEMA_ID
  ) {
    return malformedSuccess(httpStatus);
  }
  const observedJob = parseJobSnapshot(value.job);
  const job = observedJob === undefined
    ? undefined
    : admitCurrentJobSnapshot(expectedJob, observedJob);
  if (job === undefined || !jobStateIsCancelled(job.state)) {
    return malformedSuccess(httpStatus);
  }
  return Object.freeze({
    status: "committed",
    httpStatus,
    response: Object.freeze({
      schemaId: JOB_CANCELLATION_RESPONSE_SCHEMA_ID,
      job
    })
  });
}

function malformedSuccess(httpStatus: number): JobCancellationResult {
  return {
    status: "unconfirmed",
    cause: "malformed-success",
    httpStatus,
    message: "The cancellation was sent, but the response did not confirm it. The Job may already be cancelled."
  };
}
