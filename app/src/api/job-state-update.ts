import { parseJsonWithUniqueObjectNames, tryParseJsonWithUniqueObjectNames } from "../protocol/strict-json";
import { utf8ByteLength } from "../protocol/unicode";

import type { ApiClient } from "./client";
import { operation as generatedOperation } from "../generated/nmr-api/operation-jobStateUpdate";
import { createMutationExecutionContract, singleJsonSuccess } from "./public-operation-contract";
import { isJobRef, requireJobRef, type JobRef } from "./job-ref";
import { parseLiteralPathParameter } from "./literal-path-parameter";
import {
  admitCurrentJobSnapshot,
  parseJobSnapshot,
  type JobSnapshot
} from "./job-snapshot";
import { isJobAdmissionState, type JobAdmissionState } from "./job-state";
import {
  isVerifiedMutationRejection,
  problemResponseEvidence,
  type ProblemResponseEvidence
} from "./problem-response";
import {
  executeSignedJsonFetch,
  type SignedJsonPutRequest
} from "./signed-fetch-transport";

export const JOB_STATE_UPDATE_RESPONSE_SCHEMA_ID = generatedOperation.responseSchemaId;
export const JOB_STATE_UPDATE_REQUEST_SCHEMA_ID = generatedOperation.requestSchema.schemaId;
const execution = createMutationExecutionContract(generatedOperation);
export const JOB_STATE_UPDATE_OPERATION = execution.operation;
export const isDefinitiveJobStateUpdateRejectionStatus =
  execution.isDefinitiveRejectionStatus;
const operation = JOB_STATE_UPDATE_OPERATION;
const generatedSuccess = singleJsonSuccess(generatedOperation);
export type JobStateUpdatePath = { jobRef: JobRef };
export type JobStateUpdateRequestBody = Readonly<{ state: JobAdmissionState }>;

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

export function buildJobStateUpdatePath(path: JobStateUpdatePath): `/${string}` {
  return generatedOperation.pathTemplate.replace(
    "{job_ref}", requireJobRef("Job reference", path.jobRef)
  ) as `/${string}`;
}

export function parseJobStateUpdateRequestUrl(url: string): JobStateUpdatePath {
  const parsed = new URL(url);
  const jobRef = parseLiteralPathParameter(
    parsed.pathname, generatedOperation.pathTemplate, "{job_ref}", isJobRef
  );
  if (parsed.search !== "" || parsed.hash !== "" || jobRef === undefined) {
    throw new Error("Signed Job-state update must contain valid literal Job path scope.");
  }
  return { jobRef };
}

export function buildJobStateUpdateBody(body: JobStateUpdateRequestBody): string {
  if (!isJobAdmissionState(body.state)) {
    throw new Error("Job-state update requires open or closed.");
  }
  return JSON.stringify({ state: body.state });
}

export function parseJobStateUpdateBody(bodyText: string): JobStateUpdateRequestBody {
  if (utf8ByteLength(bodyText) > generatedOperation.maxRequestBodyBytes) {
    throw new Error("Signed Job-state update body exceeds its contract budget.");
  }
  const value = parseJsonWithUniqueObjectNames(bodyText);
  if (!generatedOperation.request.validate(value)) {
    throw new Error("Signed Job-state update body must match JobStateUpdateRequestV1.");
  }
  return Object.freeze({ state: value.state as JobAdmissionState });
}

export async function runJobStateUpdate(
  request: SignedJobStateUpdateRequest,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<JobStateUpdateResult> {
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
    if (isVerifiedMutationRejection(result, execution.isDefinitiveRejectionStatus)) {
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
  if (httpStatus !== generatedSuccess.status) return malformedSuccess(httpStatus, intended.state);
  const parsed = tryParseJsonWithUniqueObjectNames(bodyText);
  if (!parsed.ok) return malformedSuccess(httpStatus, intended.state);
  const value = parsed.value;
  if (
    !generatedSuccess.validate(value)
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

/**
 * @displayWhen A sent admission-state update has no authoritative outcome.
 * @evidence The intended state is retained, but transport evidence does not establish the current Job state.
 */
function unconfirmedMessage(intended: JobAdmissionState): string {
  const action = intended === "closed" ? "close" : "reopen";
  return `The request was sent, but the response did not confirm whether the Job was ${intended}. Refresh the Job before deciding whether to ${action} it again.`;
}
