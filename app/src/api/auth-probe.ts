import type { ApiProblem } from "../problem/problem-response";

import {
  isAuthStatus,
  isLikelyClockSkew
} from "./api-problem-classification";
import type { ApiClient } from "./client";
import { buildJobReadPath, getAuthProbeOperation } from "./contract";
import { executeSignedFetch } from "./signed-fetch-transport";

export const AUTH_PROBE_JOB_REF = "job:diagnostic-probe";
const AUTHORIZATION_DENIED_PROBLEM_TYPE =
  "urn:nmr-api:problem:authorization-denied";
const NOT_FOUND_PROBLEM_TYPE = "urn:nmr-api:problem:not-found";

export type SignedAuthProbeRequest = {
  method: "GET";
  url: string;
  headers: Record<string, string>;
  signal: AbortSignal;
};

export type AuthProbeResult =
  | { status: "success"; httpStatus: number }
  | { status: "reached-protected-route"; httpStatus: 403; problem: ApiProblem }
  | { status: "reached-absent-job"; httpStatus: 404; problem: ApiProblem }
  | { status: "auth-failure"; httpStatus: number; problem: ApiProblem }
  | { status: "clock-skew"; httpStatus: number; problem: ApiProblem }
  | { status: "problem"; httpStatus: number; problem: ApiProblem }
  | { status: "timeout"; message: string }
  | { status: "response-too-large"; httpStatus: number; message: string }
  | { status: "network-error"; message: string };

export function buildAuthProbeUrl(apiClient: ApiClient): string {
  // The public contract has no health route. The selected operation is the
  // bodyless job-read GET; an absent diagnostic job still proves the signed
  // request reached an authenticated API route.
  getAuthProbeOperation();
  return apiClient.url(buildJobReadPath(AUTH_PROBE_JOB_REF));
}

export async function runAuthProbe(
  request: SignedAuthProbeRequest,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<AuthProbeResult> {
  const parsedUrl = new URL(request.url);
  if (
    parsedUrl.pathname !== buildJobReadPath(AUTH_PROBE_JOB_REF) ||
    parsedUrl.search !== "" ||
    parsedUrl.hash !== ""
  ) {
    throw new Error("Signed authentication probe must target the diagnostic Job route.");
  }
  const result = await executeSignedFetch(request, fetchImpl);
  if (result.kind === "response") {
    return { status: "success", httpStatus: result.httpStatus };
  }
  if (result.kind === "problem") {
    const { httpStatus, problem } = result;
    if (isAuthStatus(httpStatus) && isLikelyClockSkew(problem)) {
      return { status: "clock-skew", httpStatus, problem };
    }
    if (
      httpStatus === 403 &&
      result.problemSource === "problem-json" &&
      problem.status === 403 &&
      problem.type === AUTHORIZATION_DENIED_PROBLEM_TYPE
    ) {
      return { status: "reached-protected-route", httpStatus: 403, problem };
    }
    if (
      httpStatus === 404 &&
      result.problemSource === "problem-json" &&
      problem.status === 404 &&
      problem.type === NOT_FOUND_PROBLEM_TYPE
    ) {
      return { status: "reached-absent-job", httpStatus: 404, problem };
    }
    if (isAuthStatus(httpStatus)) {
      return { status: "auth-failure", httpStatus, problem };
    }
    return { status: "problem", httpStatus, problem };
  }
  if (result.kind === "timeout") {
    return { status: "timeout", message: "Authentication probe timed out." };
  }
  if (result.kind === "response-too-large") {
    return {
      status: "response-too-large",
      httpStatus: result.httpStatus,
      message: "Authentication probe response exceeded the client limit."
    };
  }
  return {
    status: "network-error",
    message: "Authentication probe request failed."
  };
}
