import { parseJsonWithUniqueObjectNames, tryParseJsonWithUniqueObjectNames } from "../protocol/strict-json";
import { utf8ByteLength } from "../protocol/unicode";

import type { ApiClient } from "./client";
import { operation as generatedOperation } from "../generated/nmr-api/operation-jobDescriptionUpdate";
import { createMutationExecutionContract, singleJsonSuccess } from "./public-operation-contract";
import { isJobRef, requireJobRef, type JobRef } from "./job-ref";
import { isJobDescription, type JobDescription } from "./job-description";
import { RequestInputError } from "./request-input-error";
import { parseLiteralPathParameter } from "./literal-path-parameter";
import {
  admitCurrentJobSnapshot,
  parseJobSnapshot,
  type JobSnapshot
} from "./job-snapshot";
import {
  isVerifiedMutationRejection,
  problemResponseEvidence,
  type ProblemResponseEvidence
} from "./problem-response";
import {
  executeSignedJsonFetch,
  type SignedPatchRequest
} from "./signed-fetch-transport";

export const JOB_DESCRIPTION_UPDATE_RESPONSE_SCHEMA_ID = generatedOperation.responseSchemaId;
export const JOB_DESCRIPTION_UPDATE_REQUEST_SCHEMA_ID = generatedOperation.requestSchema.schemaId;
const execution = createMutationExecutionContract(generatedOperation);
export const JOB_DESCRIPTION_UPDATE_OPERATION = execution.operation;
export const isDefinitiveJobDescriptionUpdateRejectionStatus =
  execution.isDefinitiveRejectionStatus;
const operation = JOB_DESCRIPTION_UPDATE_OPERATION;
const generatedSuccess = singleJsonSuccess(generatedOperation);
export type JobDescriptionUpdatePath = { jobRef: JobRef };
export type JobDescriptionUpdateRequestBody = { description: JobDescription };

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

export function buildJobDescriptionUpdatePath(path: JobDescriptionUpdatePath): `/${string}` {
  return generatedOperation.pathTemplate.replace(
    "{job_ref}", requireJobRef("Job reference", path.jobRef)
  ) as `/${string}`;
}

export function parseJobDescriptionUpdateRequestUrl(url: string): JobDescriptionUpdatePath {
  const parsed = new URL(url);
  const jobRef = parseLiteralPathParameter(
    parsed.pathname, generatedOperation.pathTemplate, "{job_ref}", isJobRef
  );
  if (parsed.search !== "" || parsed.hash !== "" || jobRef === undefined) {
    throw new Error("Signed Job-description update must contain valid literal Job path scope.");
  }
  return { jobRef };
}

export function buildJobDescriptionUpdateBody(body: JobDescriptionUpdateRequestBody): string {
  if (!isJobDescription(body.description)) {
    throw new RequestInputError({ code: "job-description-update-invalid" });
  }
  const bodyText = JSON.stringify({ description: body.description });
  if (utf8ByteLength(bodyText) > generatedOperation.maxRequestBodyBytes) {
    throw new RequestInputError({ code: "job-description-update-body-too-large" });
  }
  return bodyText;
}

export function parseJobDescriptionUpdateBody(bodyText: string): JobDescriptionUpdateRequestBody {
  if (utf8ByteLength(bodyText) > generatedOperation.maxRequestBodyBytes) {
    throw new Error("Signed Job-description update body exceeds its contract budget.");
  }
  const value = parseJsonWithUniqueObjectNames(bodyText);
  if (!generatedOperation.request.validate(value)) {
    throw new Error("Signed Job-description update body must match JobDescriptionUpdateRequestV1.");
  }
  return { description: value.description as JobDescription };
}

export async function runJobDescriptionUpdate(
  request: SignedJobDescriptionUpdateRequest,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<JobDescriptionUpdateResult> {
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
    if (isVerifiedMutationRejection(result, execution.isDefinitiveRejectionStatus)) {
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
      message: `The update was sent, but the API returned HTTP ${result.httpStatus} without confirming the description. The description may already have changed.`
    };
  }
  if (result.kind === "response-too-large") {
    return {
      status: "unconfirmed",
      cause: "response-too-large",
      httpStatus: result.httpStatus,
      message:
        "The update was sent, but the response exceeded the client limit. The description may already have changed."
    };
  }
  if (result.kind === "malformed-response") {
    return malformedSuccess(result.httpStatus);
  }
  return {
    status: "unconfirmed",
    cause: result.kind,
    message: result.kind === "timeout"
      ? "The API may have received the update, but no response was received before the timeout. The description may already have changed."
      : "The API may have received the update, but the connection failed before a response was received. The description may already have changed."
  };
}

function decodeSuccess(
  httpStatus: number,
  bodyText: string,
  expectedJob: JobSnapshot,
  expectedDescription: JobSnapshot["description"]
): JobDescriptionUpdateResult {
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
      "The update was sent, but the response did not confirm the requested description. The description may already have changed."
  };
}
