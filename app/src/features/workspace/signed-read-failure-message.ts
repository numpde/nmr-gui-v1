import type { SignedReadFailure, SignedReadResponseProcessingFailure } from "../../api/signed-read-failure";
import { readProblemSummary } from "../../api/problem-response";
import { redactText } from "../../diagnostics/redaction";

export type RedactableSignedReadResult = SignedReadFailure | SignedReadResponseProcessingFailure;

export function redactedReadFailureMessage(
  result: RedactableSignedReadResult,
  secrets: readonly string[]
): string {
  const message = "message" in result
    ? result.message
    : `${readProblemSummary(result)} (${result.httpStatus})`;
  return redactText(message, secrets);
}
