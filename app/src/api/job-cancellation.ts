import {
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
import {
  isJobCancellationOperationRef,
  type JobCancellationOperationRef
} from "./job-cancellation-operation-ref";
import { isPrincipalRef, type PrincipalRef } from "./principal-ref";
import { hasExactKeys, isRecord } from "../protocol/object-shape";
import { isPublicDateTimeString } from "./public-date-time";
import {
  executeSignedJsonFetch,
  type SignedBodylessPutRequest
} from "./signed-fetch-transport";
import {
  isSha256Fingerprint,
  type Sha256Fingerprint
} from "./sha256-fingerprint";
import type { JobRef } from "./job-ref";

export type SignedJobCancellationRequest = SignedBodylessPutRequest & {
  expectedActorRef: string;
};

export type JobCancellationSuccess = Readonly<{
  schemaId: typeof JOB_CANCELLATION_RESPONSE_SCHEMA_ID;
  actorRef: PrincipalRef;
  cancelledAt: string;
  jobRef: JobRef;
  operationRef: JobCancellationOperationRef;
  replayed: boolean;
  requestFingerprint: Sha256Fingerprint;
  state: "cancelled";
}>;

export type JobCancellationResult =
  | {
      status: "committed";
      httpStatus: 200 | 201;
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
      cause:
        | "response-too-large"
        | "malformed-success";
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
  const expected = expectedCancellationFromSignedRequest(request);
  const result = await executeSignedJsonFetch(
    request,
    operation,
    fetchImpl
  );
  if (result.kind === "response") {
    return decodeJobCancellationSuccess(
      result.httpStatus,
      result.bodyText,
      result.responseHeaders,
      expected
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
    if (isDefinitiveJobCancellationRejectionStatus(result.httpStatus)) {
      const cause = jobCancellationRejectionCause(result.httpStatus);
      return {
        status: "rejected",
        cause,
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
): {
  jobRef: JobRef;
  location: string;
  actorRef: PrincipalRef;
} {
  if (!isPrincipalRef(request.expectedActorRef)) {
    throw new Error(
      "Signed Job-cancellation request must identify its expected actor."
    );
  }
  const { jobRef } = parseJobCancellationRequestUrl(request.signedRequest.url);
  const location = buildJobCancellationPath(jobRef);
  return { jobRef, location, actorRef: request.expectedActorRef };
}

function decodeJobCancellationSuccess(
  httpStatus: number,
  bodyText: string,
  responseHeaders: { location: string | null },
  expected: { jobRef: JobRef; location: string; actorRef: PrincipalRef }
): JobCancellationResult {
  if (httpStatus !== 200 && httpStatus !== 201) {
    return malformedSuccess(httpStatus);
  }
  const parsed = tryParseJsonWithUniqueObjectNames(bodyText);
  if (!parsed.ok) return malformedSuccess(httpStatus);
  const response = parseJobCancellationResponse(
    parsed.value,
    expected.jobRef,
    expected.actorRef
  );
  if (
    response === undefined ||
    response.replayed !== (httpStatus === 200) ||
    responseHeaders.location !== expected.location
  ) {
    return malformedSuccess(httpStatus);
  }
  return Object.freeze({ status: "committed", httpStatus, response });
}

function parseJobCancellationResponse(
  value: unknown,
  expectedJobRef: JobRef,
  expectedActorRef: PrincipalRef
): JobCancellationSuccess | undefined {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, JOB_CANCELLATION_RESPONSE_KEYS) ||
    value.schema_id !== JOB_CANCELLATION_RESPONSE_SCHEMA_ID ||
    value.actor_ref !== expectedActorRef ||
    !isPublicDateTimeString(value.cancelled_at) ||
    value.job_ref !== expectedJobRef ||
    !isJobCancellationOperationRef(value.operation_ref) ||
    typeof value.replayed !== "boolean" ||
    !isSha256Fingerprint(value.request_fingerprint) ||
    value.state !== "cancelled"
  ) {
    return undefined;
  }
  return Object.freeze({
    schemaId: JOB_CANCELLATION_RESPONSE_SCHEMA_ID,
    actorRef: expectedActorRef,
    cancelledAt: value.cancelled_at,
    jobRef: expectedJobRef,
    operationRef: value.operation_ref,
    replayed: value.replayed,
    requestFingerprint: value.request_fingerprint,
    state: "cancelled"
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
