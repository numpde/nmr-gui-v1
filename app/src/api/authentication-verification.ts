import type { ApiProblem } from "../problem/problem-response";

import type { ApiClient } from "./client";
import { getAuthenticationVerificationOperation } from "./contract";
import {
  executeSignedNoContentFetch,
  type SignedNoContentFetchResult
} from "./signed-fetch-transport";

export type SignedAuthenticationVerificationRequest = {
  method: "GET";
  url: string;
  headers: Record<string, string>;
  signal: AbortSignal;
};

export type AuthenticationVerificationResult =
  | { status: "success"; httpStatus: 204 }
  | { status: "authentication-failure"; httpStatus: 401; problem: ApiProblem }
  | { status: "problem"; httpStatus: number; problem: ApiProblem }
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
  const operation = getAuthenticationVerificationOperation();
  return apiClient.url(operation.pathTemplate);
}

export async function runAuthenticationVerification(
  request: SignedAuthenticationVerificationRequest,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<AuthenticationVerificationResult> {
  const operation = getAuthenticationVerificationOperation();
  const parsedUrl = new URL(request.url);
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
    operation.success,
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
        problem: result.problem
      };
    }
    return {
      status: "problem",
      httpStatus: result.httpStatus,
      problem: result.problem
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
