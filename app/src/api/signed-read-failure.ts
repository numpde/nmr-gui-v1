import {
  problemResponseEvidence,
  type ApiProblem,
  type ProblemResponseEvidence
} from "./problem-response";

import type { SignedJsonFetchResult } from "./signed-fetch-transport";

export type SignedReadFailure =
  | ({ status: "authentication-failure"; httpStatus: 401 } & ProblemResponseEvidence)
  | ({ status: "problem"; httpStatus: number } & ProblemResponseEvidence)
  | { status: "malformed-success"; httpStatus: number; problem: ApiProblem }
  | { status: "timeout"; message: string }
  | { status: "response-too-large"; httpStatus: number; message: string }
  | { status: "network-error"; message: string };

export type SignedReadResponseProcessingFailure = Readonly<{
  status: "response-processing-failure";
  httpStatus: 200;
  message: string;
}>;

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
      return freezeSignedReadFailure({ status: "timeout", message: messages.timeout });
    case "response-too-large":
      return freezeSignedReadFailure({
        status: "response-too-large",
        httpStatus: result.httpStatus,
        message: messages.responseTooLarge
      });
    case "problem": {
      const { httpStatus } = result;
      return freezeSignedReadFailure(httpStatus === 401
        ? { status: "authentication-failure", httpStatus, ...problemResponseEvidence(result) }
        : { status: "problem", httpStatus, ...problemResponseEvidence(result) });
    }
    case "network-error":
      return freezeSignedReadFailure({ status: "network-error", message: messages.networkError });
    default:
      return assertNever(result);
  }
}

export function malformedSignedReadFailure(
  httpStatus: number,
  title: string
): SignedReadFailure {
  return freezeSignedReadFailure({
    status: "malformed-success",
    httpStatus,
    problem: Object.freeze({ status: httpStatus, title })
  });
}

export function signedReadResponseProcessingFailure(
  message: string
): SignedReadResponseProcessingFailure {
  return Object.freeze({
    status: "response-processing-failure",
    httpStatus: 200,
    message
  });
}

function freezeSignedReadFailure<T extends SignedReadFailure>(failure: T): T {
  return Object.freeze(failure);
}

function assertNever(value: never): never {
  throw new Error(`Unhandled signed-read transport result: ${String(value)}`);
}
