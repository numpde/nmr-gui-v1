import {
  isVerifiedMutationRejection,
  problemResponseEvidence,
  type ProblemResponseEvidence
} from "./problem-response";
import { tryParseJsonWithUniqueObjectNames } from "../protocol/strict-json";

import type { ApiClient } from "./client";
import { operation as generatedOperation } from "../generated/nmr-api/operation-jobCancellation";
import { createMutationExecutionContract, singleJsonSuccess } from "./public-operation-contract";
import { parseLiteralPathParameter } from "./literal-path-parameter";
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
import { isJobRef, requireJobRef, type JobRef } from "./job-ref";

export const JOB_CANCELLATION_RESPONSE_SCHEMA_ID = generatedOperation.responseSchemaId;
export const JOB_CANCELLATION_REQUEST_SCHEMA_ID = generatedOperation.requestSchema.schemaId;
const execution = createMutationExecutionContract(generatedOperation);
export const JOB_CANCELLATION_OPERATION = execution.operation;
export const isDefinitiveJobCancellationRejectionStatus =
  execution.isDefinitiveRejectionStatus;
const operation = JOB_CANCELLATION_OPERATION;
const generatedSuccess = singleJsonSuccess(generatedOperation);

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

export function buildJobCancellationPath(jobRef: JobRef): `/${string}` {
  return generatedOperation.pathTemplate.replace(
    "{job_ref}", requireJobRef("Job reference", jobRef)
  ) as `/${string}`;
}

export type JobCancellationPath = { jobRef: JobRef };
export function parseJobCancellationRequestUrl(url: string): JobCancellationPath {
  const parsed = new URL(url);
  const jobRef = parseLiteralPathParameter(
    parsed.pathname, generatedOperation.pathTemplate, "{job_ref}", isJobRef
  );
  if (parsed.search !== "" || parsed.hash !== "" || jobRef === undefined) {
    throw new Error("Signed Job-cancellation request must contain valid literal Job path scope.");
  }
  return { jobRef };
}

export async function runJobCancellation(
  request: SignedJobCancellationRequest,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<JobCancellationResult> {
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
    if (isVerifiedMutationRejection(result, execution.isDefinitiveRejectionStatus)) {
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
  if (httpStatus !== generatedSuccess.status) return malformedSuccess(httpStatus);
  const parsed = tryParseJsonWithUniqueObjectNames(bodyText);
  if (!parsed.ok) return malformedSuccess(httpStatus);
  const value = parsed.value;
  if (
    !generatedSuccess.validate(value)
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
