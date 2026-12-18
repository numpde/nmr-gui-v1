import type { SignedReadFailure } from "../../api/signed-read-failure";
import { readProblemSummary } from "../../api/problem-response";
import { redactText } from "../../diagnostics/redaction";

export type SignedReadFailureState =
  | { status: "authentication-failure"; httpStatus: 401; title: string }
  | {
      status: "problem" | "malformed-success";
      httpStatus: number;
      title: string;
    }
  | { status: "timeout" | "network-error"; message: string }
  | { status: "response-too-large"; httpStatus: number; message: string };

export type DiscoveryAttemptFailure =
  | SignedReadFailureState
  | { status: "invalid"; message: string };

export type DiscoveryFailure =
  | DiscoveryAttemptFailure
  | { status: "aggregation-conflict"; httpStatus: number; title: string };

/** Translate returned discovery failures into the redacted controller shape. */
export function discoveryFailureFromResult(
  result: SignedReadFailure,
  secrets: readonly string[]
): SignedReadFailureState {
  if (result.status === "network-error" || result.status === "timeout") {
    return { status: result.status, message: redactText(result.message, secrets) };
  }
  if (result.status === "response-too-large") {
    return {
      status: result.status,
      httpStatus: result.httpStatus,
      message: redactText(result.message, secrets)
    };
  }
  const title = redactText(readProblemSummary(result), secrets);
  // Keep the authentication failure paired with its literal 401 status.
  if (result.status === "authentication-failure") {
    return { status: "authentication-failure", httpStatus: result.httpStatus, title };
  }
  return { status: result.status, httpStatus: result.httpStatus, title };
}
