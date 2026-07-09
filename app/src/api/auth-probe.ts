import {
  decodeProblemResponseEnvelope,
  type ApiProblem
} from "../problem/problem-response";

import type { ApiClient } from "./client";
import { buildJobReadPath, getAuthProbeOperation } from "./contract";

export const AUTH_PROBE_JOB_REF = "job:diagnostic-probe";
const AUTHORIZATION_DENIED_PROBLEM_TYPE =
  "urn:nmr-api:problem:authorization-denied";
const NOT_FOUND_PROBLEM_TYPE = "urn:nmr-api:problem:not-found";

export type SignedAuthProbeRequest = {
  method: "GET";
  url: string;
  headers: Record<string, string>;
};

export type AuthProbeResult =
  | { status: "success"; httpStatus: number }
  | { status: "reached-protected-route"; httpStatus: 403; problem: ApiProblem }
  | { status: "reached-absent-job"; httpStatus: 404; problem: ApiProblem }
  | { status: "auth-failure"; httpStatus: number; problem: ApiProblem }
  | { status: "clock-skew"; httpStatus: number; problem: ApiProblem }
  | { status: "problem"; httpStatus: number; problem: ApiProblem }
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
  try {
    const response = await fetchImpl(request.url, {
      method: request.method,
      headers: {
        Accept: "application/json, application/problem+json",
        ...request.headers
      },
      cache: "no-store",
      credentials: "omit",
      redirect: "error"
    });

    if (response.ok) {
      return { status: "success", httpStatus: response.status };
    }

    const decodedProblem = decodeProblemResponseEnvelope(
      response.status,
      response.headers.get("content-type"),
      await response.text()
    );
    const { problem } = decodedProblem;
    if (isAuthStatus(response.status) && isLikelyClockSkew(problem)) {
      return { status: "clock-skew", httpStatus: response.status, problem };
    }
    if (
      response.status === 403 &&
      decodedProblem.source === "problem-json" &&
      problem.status === 403 &&
      problem.type === AUTHORIZATION_DENIED_PROBLEM_TYPE
    ) {
      return { status: "reached-protected-route", httpStatus: 403, problem };
    }
    if (
      response.status === 404 &&
      decodedProblem.source === "problem-json" &&
      problem.status === 404 &&
      problem.type === NOT_FOUND_PROBLEM_TYPE
    ) {
      return { status: "reached-absent-job", httpStatus: 404, problem };
    }
    if (isAuthStatus(response.status)) {
      return { status: "auth-failure", httpStatus: response.status, problem };
    }
    return { status: "problem", httpStatus: response.status, problem };
  } catch (error) {
    return {
      status: "network-error",
      message: error instanceof Error ? error.message : "Network request failed."
    };
  }
}

function isAuthStatus(status: number): boolean {
  return status === 401 || status === 403;
}

function isLikelyClockSkew(problem: ApiProblem): boolean {
  const problemText = [problem.title, problem.detail, problem.type]
    .filter((value) => value !== undefined)
    .join(" ");
  return /\b(clock|created|expired|expires|signature expired|timestamp)\b/i.test(
    problemText
  );
}
