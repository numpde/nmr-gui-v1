import {
  isVerifiedMutationRejection,
  problemResponseEvidence,
  type ProblemResponseEvidence
} from "./problem-response";
import type { ApiClient } from "./client";
import { operation as generatedOperation } from "../generated/nmr-api/operation-job_deletion";
import { noContentApiOperation } from "./public-operation-contract";
import { parseLiteralPathParameter } from "./literal-path-parameter";
import {
  executeSignedNoContentFetch,
  type SignedDeleteRequest
} from "./signed-fetch-transport";
import { isJobRef, requireJobRef, type JobRef } from "./job-ref";

export const JOB_DELETION_OPERATION = noContentApiOperation(generatedOperation);
export const isDefinitiveJobDeletionRejectionStatus = (status: number): boolean =>
  status === 400 || status === 401 || status === 403;
const operation = JOB_DELETION_OPERATION;

export type SignedJobDeletionRequest = SignedDeleteRequest;

export type JobDeletionResult =
  | { status: "committed"; httpStatus: 204 }
  | ({
      status: "rejected";
      cause: "invalid-request" | "authentication-failure" | "denied";
      httpStatus: number;
    } & ProblemResponseEvidence)
  | {
      status: "unconfirmed";
      cause: "timeout" | "network-error";
      message: string;
    }
  | {
      status: "unconfirmed";
      cause: "malformed-response";
      httpStatus: number;
      message: string;
    }
  | ({
      status: "unconfirmed";
      cause: "unconfirmed-response";
      httpStatus: number;
      message: string;
    } & ProblemResponseEvidence);

export function buildJobDeletionUrl(apiClient: ApiClient, jobRef: JobRef): string {
  return apiClient.url(buildJobDeletionPath(jobRef));
}

export function buildJobDeletionPath(jobRef: JobRef): `/${string}` {
  return generatedOperation.pathTemplate.replace(
    "{job_ref}", requireJobRef("Job reference", jobRef)
  ) as `/${string}`;
}

export type JobDeletionPath = { jobRef: JobRef };
export function parseJobDeletionRequestUrl(url: string): JobDeletionPath {
  const parsed = new URL(url);
  const jobRef = parseLiteralPathParameter(
    parsed.pathname, generatedOperation.pathTemplate, "{job_ref}", isJobRef
  );
  if (parsed.search !== "" || parsed.hash !== "" || jobRef === undefined) {
    throw new Error("Signed Job-deletion request must contain valid literal Job path scope.");
  }
  return { jobRef };
}

export async function runJobDeletion(
  request: SignedJobDeletionRequest,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<JobDeletionResult> {
  const { jobRef } = parseJobDeletionRequestUrl(request.signedRequest.url);
  const result = await executeSignedNoContentFetch(request, operation, fetchImpl);
  if (result.kind === "no-content-response") {
    return { status: "committed", httpStatus: result.httpStatus };
  }
  if (result.kind === "timeout") {
    return {
      status: "unconfirmed",
      cause: "timeout",
      message: `The API may have received deletion of ${jobRef}, but no response arrived before the timeout.`
    };
  }
  if (result.kind === "network-error") {
    return {
      status: "unconfirmed",
      cause: "network-error",
      message: `The API may have received deletion of ${jobRef}, but the response could not be received.`
    };
  }
  if (result.kind === "malformed-response") {
    return {
      status: "unconfirmed",
      cause: "malformed-response",
      httpStatus: result.httpStatus,
      message: `The deletion request for ${jobRef} was sent, but the response did not match the API contract.`
    };
  }
  if (isVerifiedMutationRejection(result, isDefinitiveJobDeletionRejectionStatus)) {
    return {
      status: "rejected",
      cause: deletionRejectionCause(result.httpStatus),
      httpStatus: result.httpStatus,
      ...problemResponseEvidence(result)
    };
  }
  return {
    status: "unconfirmed",
    cause: "unconfirmed-response",
    httpStatus: result.httpStatus,
    ...problemResponseEvidence(result),
    message: `The response did not confirm deletion of ${jobRef}. The Job may already be deleted. Retry the same deletion if it is still wanted.`
  };
}

function deletionRejectionCause(
  httpStatus: number
): Extract<JobDeletionResult, { status: "rejected" }>['cause'] {
  if (httpStatus === 401) return "authentication-failure";
  if (httpStatus === 403) return "denied";
  return "invalid-request";
}
