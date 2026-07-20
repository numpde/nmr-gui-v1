import { tryParseJsonWithUniqueObjectNames } from "../protocol/strict-json";
import { hasExactKeys, isRecord } from "../protocol/object-shape";

import type { ApiClient } from "./client";
import {
  buildJobDescriptionUpdateBody,
  buildJobDescriptionUpdatePath,
  getJobDescriptionUpdateOperation,
  isDefinitiveJobDescriptionUpdateRejectionStatus,
  JOB_DESCRIPTION_UPDATE_RESPONSE_KEYS,
  JOB_DESCRIPTION_UPDATE_RESPONSE_SCHEMA_ID,
  parseJobDescriptionUpdateBody,
  parseJobDescriptionUpdateRequestUrl,
  type JobDescriptionUpdatePath,
  type JobDescriptionUpdateRequestBody
} from "./contract";
import {
  admitCurrentJobSnapshot,
  parseJobSnapshot,
  type JobSnapshot
} from "./job-snapshot";
import {
  problemResponseEvidence,
  type ProblemResponseEvidence
} from "./problem-response";
import {
  executeSignedJsonFetch,
  type SignedPatchRequest
} from "./signed-fetch-transport";

export type SignedJobDescriptionUpdateRequest = SignedPatchRequest & {
  expectedJob: JobSnapshot;
};

export type JobDescriptionUpdateSuccess = Readonly<{
  schemaId: typeof JOB_DESCRIPTION_UPDATE_RESPONSE_SCHEMA_ID;
  job: JobSnapshot;
}>;

export type JobDescriptionUpdateResult =
  | {
      status: "success";
      httpStatus: 200;
      response: JobDescriptionUpdateSuccess;
    }
  | {
      status: "unconfirmed";
      cause: "malformed-success" | "response-too-large";
      httpStatus: number;
      message: string;
    }
  | {
      status: "unconfirmed";
      cause: "network-error" | "timeout";
      message: string;
    }
  | ({
      status: "rejected";
      httpStatus: number;
    } & ProblemResponseEvidence)
  | ({
      status: "unconfirmed";
      cause: "problem";
      httpStatus: number;
      message: string;
    } & ProblemResponseEvidence);

export function buildJobDescriptionUpdateUrl(
  apiClient: ApiClient,
  path: JobDescriptionUpdatePath
): string {
  return apiClient.url(buildJobDescriptionUpdatePath(path));
}

export function buildUnsignedJobDescriptionUpdateBody(
  body: JobDescriptionUpdateRequestBody
): string {
  return buildJobDescriptionUpdateBody(body);
}

export async function runJobDescriptionUpdate(
  request: SignedJobDescriptionUpdateRequest,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<JobDescriptionUpdateResult> {
  const operation = getJobDescriptionUpdateOperation();
  const { jobRef } = parseJobDescriptionUpdateRequestUrl(request.signedRequest.url);
  const expectedJob = Object.freeze({ ...request.expectedJob });
  if (expectedJob.jobRef !== jobRef) {
    throw new Error(
      "Signed Job-description update must carry the selected Job snapshot."
    );
  }
  const expected = parseJobDescriptionUpdateBody(request.signedRequest.body);
  const result = await executeSignedJsonFetch(
    request,
    operation,
    fetchImpl
  );
  if (result.kind === "response") {
    return decodeSuccess(
      result.httpStatus,
      result.bodyText,
      expectedJob,
      expected.description
    );
  }
  if (result.kind === "problem") {
    const evidence = problemResponseEvidence(result);
    if (isDefinitiveJobDescriptionUpdateRejectionStatus(result.httpStatus)) {
      return {
        status: "rejected",
        httpStatus: result.httpStatus,
        ...evidence
      };
    }
    return {
      status: "unconfirmed",
      cause: "problem",
      httpStatus: result.httpStatus,
      ...evidence,
      message: `The API returned ${result.httpStatus}, so the description update is unconfirmed. Retry the same value if it is still desired.`
    };
  }
  if (result.kind === "response-too-large") {
    return {
      status: "unconfirmed",
      cause: "response-too-large",
      httpStatus: result.httpStatus,
      message:
        "The API response exceeded the client limit, so the description update is unconfirmed."
    };
  }
  if (result.kind === "malformed-response") {
    return malformedSuccess(result.httpStatus);
  }
  return {
    status: "unconfirmed",
    cause: result.kind,
    message: result.kind === "timeout"
      ? "The description update timed out and is unconfirmed."
      : "The description update failed at the network boundary and is unconfirmed."
  };
}

function decodeSuccess(
  httpStatus: number,
  bodyText: string,
  expectedJob: JobSnapshot,
  expectedDescription: JobSnapshot["description"]
): JobDescriptionUpdateResult {
  if (httpStatus !== 200) return malformedSuccess(httpStatus);
  const parsed = tryParseJsonWithUniqueObjectNames(bodyText);
  if (!parsed.ok) return malformedSuccess(httpStatus);
  const value = parsed.value;
  if (
    !isRecord(value) ||
    !hasExactKeys(value, JOB_DESCRIPTION_UPDATE_RESPONSE_KEYS) ||
    value.schema_id !== JOB_DESCRIPTION_UPDATE_RESPONSE_SCHEMA_ID
  ) {
    return malformedSuccess(httpStatus);
  }
  const observedJob = parseJobSnapshot(value.job);
  const job = observedJob === undefined
    ? undefined
    : admitCurrentJobSnapshot(expectedJob, observedJob);
  if (
    job === undefined ||
    job.description !== expectedDescription
  ) {
    return malformedSuccess(httpStatus);
  }
  return Object.freeze({
    status: "success",
    httpStatus,
    response: Object.freeze({
      schemaId: JOB_DESCRIPTION_UPDATE_RESPONSE_SCHEMA_ID,
      job
    })
  });
}

function malformedSuccess(httpStatus: number): JobDescriptionUpdateResult {
  return {
    status: "unconfirmed",
    cause: "malformed-success",
    httpStatus,
    message:
      "The API response did not verify the requested description, so the update is unconfirmed."
  };
}
