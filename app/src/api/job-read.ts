import { tryParseJsonWithUniqueObjectNames } from "../protocol/strict-json";

import type { ApiClient } from "./client";
import { operation as generatedOperation } from "../generated/nmr-api/operation-jobRead";
import { apiOperation, singleJsonSuccess } from "./public-operation-contract";
import { parseLiteralPathParameter } from "./literal-path-parameter";
import { parseJobSnapshot, type JobSnapshot } from "./job-snapshot";
import { isJobRef, requireJobRef, type JobRef } from "./job-ref";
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
  signedReadResponseProcessingFailure,
  type SignedReadFailure,
  type SignedReadResponseProcessingFailure,
  type SignedReadFailureMessages
} from "./signed-read-failure";

export type JobReadPath = { jobRef: JobRef };
export const JOB_READ_RESPONSE_SCHEMA_ID = generatedOperation.responseSchemaId;
export const JOB_READ_OPERATION = apiOperation(generatedOperation);
const operation = JOB_READ_OPERATION;
const generatedSuccess = singleJsonSuccess(generatedOperation);

export type SignedJobReadRequest = SignedGetRequest;

export type JobReadSuccess = Readonly<{
  schemaId: typeof JOB_READ_RESPONSE_SCHEMA_ID;
  job: JobSnapshot;
  specification: JobSpecification;
}>;

export type JobReadResult =
  | { status: "success"; httpStatus: 200; response: JobReadSuccess }
  | SignedReadResponseProcessingFailure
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

export function buildJobReadPath(input: JobReadPath): `/${string}` {
  return generatedOperation.pathTemplate.replace(
    "{job_ref}",
    requireJobRef("Job reference", input.jobRef)
  ) as `/${string}`;
}

export function parseJobReadRequestUrl(url: string): JobReadPath {
  const parsed = new URL(url);
  const jobRef = parseLiteralPathParameter(
    parsed.pathname,
    generatedOperation.pathTemplate,
    "{job_ref}",
    isJobRef
  );
  if (parsed.search !== "" || parsed.hash !== "" || jobRef === undefined) {
    throw new Error("Signed Job-read request must contain one valid literal job_ref.");
  }
  return { jobRef };
}

export async function runJobRead(
  request: SignedJobReadRequest,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<JobReadResult> {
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
  if (httpStatus !== generatedSuccess.status) return malformedSuccess(httpStatus);
  const parsed = tryParseJsonWithUniqueObjectNames(bodyText);
  if (!parsed.ok) return malformedSuccess(httpStatus);
  const value = parsed.value;
  if (
    !generatedSuccess.validate(value)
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
      return signedReadResponseProcessingFailure(
        "This client could not verify the selected Job's analysis-input fingerprint. Try loading the analysis input again."
      );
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
