import {
  problemResponseEvidence,
  type ProblemResponseEvidence
} from "../problem/problem-response";
import { tryParseJsonWithUniqueObjectNames } from "../protocol/strict-json";

import type { ApiClient } from "./client";
import {
  buildJobCancellationPath,
  getJobCancellationOperation,
  isDefinitiveJobCancellationRejectionStatus,
  JOB_CANCELLATION_ACTION,
  JOB_CANCELLATION_OPERATION_REF_PATTERN,
  JOB_CANCELLATION_REQUEST_SCHEMA_ID,
  JOB_CANCELLATION_RESPONSE_KEYS,
  JOB_CANCELLATION_RESPONSE_SCHEMA_ID
} from "./contract";
import {
  isPublicNonEmptyText,
  isSha256Fingerprint
} from "./api-scalars";
import { hasExactKeys, isRecord } from "./api-response-shape";
import { isPublicDateTimeString } from "./public-date-time";
import { executeSignedJsonFetch } from "./signed-fetch-transport";
import { sha256Fingerprint } from "./sha256-fingerprint";

export type SignedJobCancellationRequest = {
  method: "PUT";
  url: string;
  expectedApiOrigin: string;
  headers: Record<string, string>;
  expectedActorRef: string;
  signal: AbortSignal;
};

export type JobCancellationSuccess = {
  schemaId: typeof JOB_CANCELLATION_RESPONSE_SCHEMA_ID;
  actorRef: string;
  cancelledAt: string;
  jobRef: string;
  operationRef: string;
  replayed: boolean;
  requestFingerprint: string;
  state: "cancelled";
};

export type JobCancellationResult =
  | {
      status: "committed";
      httpStatus: 200 | 201;
      response: JobCancellationSuccess;
    }
  | ({
      status: "rejected";
      cause: "invalid-request" | "authentication-failure" | "denied";
      httpStatus: 400 | 401 | 403;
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
        | "malformed-success"
        | "response-processing-failure";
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
  jobRef: string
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
    operation.method,
    fetchImpl
  );
  if (result.kind === "response") {
    return await decodeJobCancellationSuccess(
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
      message: "Job cancellation timed out before its response was confirmed."
    };
  }
  if (result.kind === "response-too-large") {
    return {
      status: "unconfirmed",
      cause: "response-too-large",
      httpStatus: result.httpStatus,
      message: "Job cancellation returned a response larger than the client limit."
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
      message: "The API did not return a definitive Job-cancellation outcome."
    };
  }
  return {
    status: "unconfirmed",
    cause: "network-error",
    message: "The Job-cancellation response was not received."
  };
}

function jobCancellationRejectionCause(
  httpStatus: 400 | 401 | 403
): "invalid-request" | "authentication-failure" | "denied" {
  switch (httpStatus) {
    case 400:
      return "invalid-request";
    case 401:
      return "authentication-failure";
    case 403:
      return "denied";
  }
}

function expectedCancellationFromSignedRequest(
  request: SignedJobCancellationRequest
): {
  jobRef: string;
  location: string;
  actorRef: string;
} {
  if (!isPublicNonEmptyText(request.expectedActorRef)) {
    throw new Error(
      "Signed Job-cancellation request must identify its expected actor."
    );
  }
  const operation = getJobCancellationOperation();
  const parsed = new URL(request.url);
  const [prefix, suffix] = operation.pathTemplate.split("{job_ref}");
  if (
    prefix === undefined ||
    suffix === undefined ||
    !parsed.pathname.startsWith(prefix) ||
    !parsed.pathname.endsWith(suffix) ||
    parsed.search !== "" ||
    parsed.hash !== ""
  ) {
    throw new Error(
      "Signed Job-cancellation request must target its exact contract route."
    );
  }
  const jobRef = parsed.pathname.slice(prefix.length, -suffix.length);
  const location = buildJobCancellationPath(jobRef);
  if (parsed.pathname !== location) {
    throw new Error(
      "Signed Job-cancellation request must target its exact contract route."
    );
  }
  return { jobRef, location, actorRef: request.expectedActorRef };
}

async function decodeJobCancellationSuccess(
  httpStatus: number,
  bodyText: string,
  responseHeaders: { location: string | null },
  expected: { jobRef: string; location: string; actorRef: string }
): Promise<JobCancellationResult> {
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
  let requestFingerprint: string;
  try {
    requestFingerprint = await sha256Fingerprint(
      JSON.stringify({
        action: JOB_CANCELLATION_ACTION,
        job_ref: expected.jobRef,
        schema_id: JOB_CANCELLATION_REQUEST_SCHEMA_ID
      })
    );
  } catch {
    return responseProcessingFailure(httpStatus);
  }
  return response.requestFingerprint === requestFingerprint
    ? { status: "committed", httpStatus, response }
    : malformedSuccess(httpStatus);
}

function parseJobCancellationResponse(
  value: unknown,
  expectedJobRef: string,
  expectedActorRef: string
): JobCancellationSuccess | undefined {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, JOB_CANCELLATION_RESPONSE_KEYS) ||
    value.schema_id !== JOB_CANCELLATION_RESPONSE_SCHEMA_ID ||
    value.actor_ref !== expectedActorRef ||
    !isPublicDateTimeString(value.cancelled_at) ||
    value.job_ref !== expectedJobRef ||
    typeof value.operation_ref !== "string" ||
    !new RegExp(JOB_CANCELLATION_OPERATION_REF_PATTERN).test(
      value.operation_ref
    ) ||
    typeof value.replayed !== "boolean" ||
    !isSha256Fingerprint(value.request_fingerprint) ||
    value.state !== "cancelled"
  ) {
    return undefined;
  }
  return {
    schemaId: JOB_CANCELLATION_RESPONSE_SCHEMA_ID,
    actorRef: value.actor_ref,
    cancelledAt: value.cancelled_at,
    jobRef: value.job_ref,
    operationRef: value.operation_ref,
    replayed: value.replayed,
    requestFingerprint: value.request_fingerprint,
    state: "cancelled"
  };
}

function malformedSuccess(httpStatus: number): JobCancellationResult {
  return {
    status: "unconfirmed",
    cause: "malformed-success",
    httpStatus,
    message: "Job cancellation returned a response that did not match its contract."
  };
}

function responseProcessingFailure(
  httpStatus: number
): JobCancellationResult {
  return {
    status: "unconfirmed",
    cause: "response-processing-failure",
    httpStatus,
    message:
      "This client could not verify the Job-cancellation receipt, so cancellation is unconfirmed. Retry the same cancellation."
  };
}
