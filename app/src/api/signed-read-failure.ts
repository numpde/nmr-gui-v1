import {
  problemResponseEvidence,
  type ApiProblem,
  type ProblemResponseEvidence
} from "../problem/problem-response";

import { isAuthStatus } from "./api-problem-classification";
import type { SignedJsonFetchResult } from "./signed-fetch-transport";

export type SignedReadFailure =
  | ({ status: "auth-failure"; httpStatus: number } & ProblemResponseEvidence)
  | ({ status: "problem"; httpStatus: number } & ProblemResponseEvidence)
  | { status: "malformed-success"; httpStatus: number; problem: ApiProblem }
  | { status: "timeout"; message: string }
  | { status: "response-too-large"; httpStatus: number; message: string }
  | { status: "network-error"; message: string };

export type SignedReadFailureMessages = Readonly<{
  malformedResponseTitle: string;
  timeout: string;
  responseTooLarge: string;
  networkError: string;
}>;

type TransportFailure = Exclude<SignedJsonFetchResult, { kind: "response" }>;

export function mapSignedReadFailure(
  result: TransportFailure,
  messages: SignedReadFailureMessages
): SignedReadFailure {
  switch (result.kind) {
    case "malformed-response":
      return malformedSignedReadFailure(
        result.httpStatus,
        messages.malformedResponseTitle
      );
    case "timeout":
      return { status: "timeout", message: messages.timeout };
    case "response-too-large":
      return {
        status: "response-too-large",
        httpStatus: result.httpStatus,
        message: messages.responseTooLarge
      };
    case "problem": {
      const { httpStatus } = result;
      return isAuthStatus(httpStatus)
        ? { status: "auth-failure", httpStatus, ...problemResponseEvidence(result) }
        : { status: "problem", httpStatus, ...problemResponseEvidence(result) };
    }
    case "network-error":
      return { status: "network-error", message: messages.networkError };
    default:
      return assertNever(result);
  }
}

export function malformedSignedReadFailure(
  httpStatus: number,
  title: string
): SignedReadFailure {
  return {
    status: "malformed-success",
    httpStatus,
    problem: { status: httpStatus, title }
  };
}

function assertNever(value: never): never {
  throw new Error(`Unhandled signed-read transport result: ${String(value)}`);
}
