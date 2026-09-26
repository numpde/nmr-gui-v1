import {
  problemResponseEvidence,
  type ProblemResponseEvidence
} from "./problem-response";

import type { ApiClient } from "./client";
import { operation as generatedOperation } from "../generated/nmr-api/operation-authenticationVerify";
import { noContentApiOperation } from "./public-operation-contract";
import {
  executeSignedNoContentFetch,
  type SignedGetRequest,
  type SignedNoContentFetchResult
} from "./signed-fetch-transport";

export const AUTHENTICATION_VERIFICATION_OPERATION = noContentApiOperation(generatedOperation);
const operation = AUTHENTICATION_VERIFICATION_OPERATION;

export type SignedAuthenticationVerificationRequest = SignedGetRequest;

export type AuthenticationVerificationResult =
  | { status: "success"; httpStatus: 204 }
  | ({ status: "authentication-failure"; httpStatus: 401 } & ProblemResponseEvidence)
  | ({ status: "problem"; httpStatus: number } & ProblemResponseEvidence)
  | {
      status: "malformed-response";
      httpStatus: number;
      reason: Extract<
        SignedNoContentFetchResult,
        { kind: "malformed-response" }
      >["reason"];
      message: string;
    }
  | { status: "timeout"; message: string }
  | { status: "network-error"; message: string };

export function buildAuthenticationVerificationUrl(apiClient: ApiClient): string {
  return apiClient.url(operation.pathTemplate as `/${string}`);
}

export async function runAuthenticationVerification(
  request: SignedAuthenticationVerificationRequest,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<AuthenticationVerificationResult> {
  const parsedUrl = new URL(request.signedRequest.url);
  if (
    parsedUrl.pathname !== operation.pathTemplate ||
    parsedUrl.search !== "" ||
    parsedUrl.hash !== ""
  ) {
    throw new Error(
      "Signed authentication verification must target its exact contract route."
    );
  }

  const result = await executeSignedNoContentFetch(
    request,
    operation,
    fetchImpl
  );
  if (result.kind === "no-content-response") {
    return { status: "success", httpStatus: result.httpStatus };
  }
  if (result.kind === "malformed-response") {
    return {
      status: "malformed-response",
      httpStatus: result.httpStatus,
      reason: result.reason,
      message: "Authentication-verification response did not match the API contract."
    };
  }
  if (result.kind === "problem") {
    if (result.httpStatus === 401) {
      return {
        status: "authentication-failure",
        httpStatus: 401,
        ...problemResponseEvidence(result)
      };
    }
    return {
      status: "problem",
      httpStatus: result.httpStatus,
      ...problemResponseEvidence(result)
    };
  }
  if (result.kind === "timeout") {
    return {
      status: "timeout",
      message: "Authentication verification timed out."
    };
  }
  return {
    status: "network-error",
    message: "Authentication verification request failed."
  };
}
