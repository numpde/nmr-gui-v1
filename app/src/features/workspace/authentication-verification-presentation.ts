import type { AuthenticationVerificationState } from "./authentication-verification-state";

export function authenticationVerificationMessage(
  verification: AuthenticationVerificationState
): string | undefined {
  switch (verification.status) {
    case "idle":
      return undefined;
    case "running":
      return "Verifying signed request.";
    case "invalid":
      return verification.message;
    case "success":
      return `Signed verification request accepted (HTTP ${verification.httpStatus}).`;
    case "authentication-failure":
      return `Verification request rejected (HTTP ${verification.httpStatus}): ${verification.title}`;
    case "problem":
      return `Verification request failed (HTTP ${verification.httpStatus}): ${verification.title}`;
    case "malformed-response":
      return `Verification response did not match the API contract (HTTP ${verification.httpStatus}).`;
    case "network-error":
      return "Verification request failed before a response was received.";
    case "timeout":
      return "Verification request timed out before a response was received.";
  }
}
