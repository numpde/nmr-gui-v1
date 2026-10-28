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
      return `Authentication succeeded for this request (HTTP ${verification.httpStatus}). Other operations still require their own permissions.`;
    case "authentication-failure":
      return `This request did not pass the authentication check (HTTP ${verification.httpStatus}): ${verification.title}`;
    case "problem":
      return `The authentication check failed (HTTP ${verification.httpStatus}): ${verification.title}`;
    case "malformed-response":
      return `The authentication check returned an unexpected response (HTTP ${verification.httpStatus}). If this happens again, contact the service operator.`;
    case "network-error":
      return "A network error prevented us from confirming authentication. Try verifying again.";
    case "timeout":
      return "We could not confirm authentication before the timeout. Try verifying again.";
  }
}
