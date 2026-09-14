import { tryParseJsonWithUniqueObjectNames } from "../protocol/strict-json";
import { hasExactKeys, isRecord } from "../protocol/object-shape";

import type { ApiClient } from "./client";
import {
  buildJobStateUpdateBody,
  buildJobStateUpdatePath,
  getJobStateUpdateOperation,
  isDefinitiveJobStateUpdateRejectionStatus,
  JOB_STATE_UPDATE_RESPONSE_KEYS,
  JOB_STATE_UPDATE_RESPONSE_SCHEMA_ID,
  parseJobStateUpdateBody,
  parseJobStateUpdateRequestUrl,
  type JobStateUpdatePath,
  type JobStateUpdateRequestBody
} from "./contract";
import {
  admitCurrentJobSnapshot,
  parseJobSnapshot,
  type JobSnapshot
} from "./job-snapshot";
import type { JobAdmissionState } from "./job-state";
import {
  isVerifiedMutationRejection,
  problemResponseEvidence,
  type ProblemResponseEvidence
} from "./problem-response";
import {
  executeSignedJsonFetch,
  type SignedJsonPutRequest
} from "./signed-fetch-transport";

export type SignedJobStateUpdateRequest = SignedJsonPutRequest & Readonly<{
  expectedJob: JobSnapshot;
}>;

export type JobStateUpdateResult =
  | Readonly<{
      status: "committed";
      httpStatus: 200;
      response: Readonly<{
        schemaId: typeof JOB_STATE_UPDATE_RESPONSE_SCHEMA_ID;
        job: JobSnapshot;
      }>;
    }>
  | (Readonly<{ status: "rejected"; httpStatus: number }> &
      ProblemResponseEvidence)
  | Readonly<{
      status: "unconfirmed";
      cause: "malformed-success" | "response-too-large";
      httpStatus: number;
      message: string;
    }>
  | Readonly<{
      status: "unconfirmed";
      cause: "network-error" | "timeout";
      message: string;
    }>
  | (Readonly<{
      status: "unconfirmed";
      cause: "problem";
      httpStatus: number;
      message: string;
    }> & ProblemResponseEvidence);

export function buildJobStateUpdateUrl(
  apiClient: ApiClient,
  path: JobStateUpdatePath
): string {
  return apiClient.url(buildJobStateUpdatePath(path));
}

export function buildUnsignedJobStateUpdateBody(
  state: JobAdmissionState
): string {
  return buildJobStateUpdateBody({ state });
}

export async function runJobStateUpdate(
  request: SignedJobStateUpdateRequest,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<JobStateUpdateResult> {
  const operation = getJobStateUpdateOperation();
  const { jobRef } = parseJobStateUpdateRequestUrl(request.signedRequest.url);
  if (request.expectedJob.jobRef !== jobRef) {
    throw new Error(
      "Signed Job-state update must carry the selected Job snapshot."
    );
  }
  const intended = parseJobStateUpdateBody(request.signedRequest.body);
  const result = await executeSignedJsonFetch(request, operation, fetchImpl);
  if (result.kind === "response") {
    return decodeSuccess(
      result.httpStatus,
      result.bodyText,
      request.expectedJob,
      intended
    );
  }
  if (result.kind === "problem") {
    const evidence = problemResponseEvidence(result);
    if (isVerifiedMutationRejection(result, isDefinitiveJobStateUpdateRejectionStatus)) {
      return { status: "rejected", httpStatus: result.httpStatus, ...evidence };
    }
    return {
      status: "unconfirmed",
      cause: "problem",
      httpStatus: result.httpStatus,
      ...evidence,
      message: unconfirmedMessage(intended.state)
    };
  }
  if (result.kind === "response-too-large") {
    return {
      status: "unconfirmed",
      cause: result.kind,
      httpStatus: result.httpStatus,
      message: unconfirmedMessage(intended.state)
    };
  }
  if (result.kind === "malformed-response") {
    return malformedSuccess(result.httpStatus, intended.state);
  }
  return {
    status: "unconfirmed",
    cause: result.kind,
    message: unconfirmedMessage(intended.state)
  };
}

function decodeSuccess(
  httpStatus: number,
  bodyText: string,
  expectedJob: JobSnapshot,
  intended: JobStateUpdateRequestBody
): JobStateUpdateResult {
  if (httpStatus !== 200) return malformedSuccess(httpStatus, intended.state);
  const parsed = tryParseJsonWithUniqueObjectNames(bodyText);
  if (!parsed.ok) return malformedSuccess(httpStatus, intended.state);
  const value = parsed.value;
  if (
    !isRecord(value) ||
    !hasExactKeys(value, JOB_STATE_UPDATE_RESPONSE_KEYS) ||
    value.schema_id !== JOB_STATE_UPDATE_RESPONSE_SCHEMA_ID
  ) return malformedSuccess(httpStatus, intended.state);
  const observed = parseJobSnapshot(value.job);
  const job = observed === undefined
    ? undefined
    : admitCurrentJobSnapshot(expectedJob, observed);
  if (job === undefined || job.state !== intended.state) {
    return malformedSuccess(httpStatus, intended.state);
  }
  return Object.freeze({
    status: "committed",
    httpStatus: 200,
    response: Object.freeze({
      schemaId: JOB_STATE_UPDATE_RESPONSE_SCHEMA_ID,
      job
    })
  });
}

function malformedSuccess(
  httpStatus: number,
  intended: JobAdmissionState
): JobStateUpdateResult {
  return {
    status: "unconfirmed",
    cause: "malformed-success",
    httpStatus,
    message: unconfirmedMessage(intended)
  };
}

function unconfirmedMessage(intended: JobAdmissionState): string {
  const action = intended === "closed" ? "close" : "reopen";
  return `The request was sent, but the response did not confirm whether the Job was ${intended}. Refresh the Job before deciding whether to ${action} it again.`;
}
