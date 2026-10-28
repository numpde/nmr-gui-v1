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
      return `Authentication check passed (HTTP ${verification.httpStatus}). Project and operation permissions are checked separately.`;
    case "authentication-failure":
      return `Authentication check rejected (HTTP ${verification.httpStatus}): ${verification.title}`;
    case "problem":
      return `Authentication check failed (HTTP ${verification.httpStatus}): ${verification.title}`;
    case "malformed-response":
      return `The authentication check returned an unexpected response (HTTP ${verification.httpStatus}). If this happens again, contact the service operator.`;
    case "network-error":
      return "A network error prevented us from confirming authentication. Try verifying again.";
    case "timeout":
      return "The authentication check timed out without a confirmed result. Try verifying again.";
  }
}
