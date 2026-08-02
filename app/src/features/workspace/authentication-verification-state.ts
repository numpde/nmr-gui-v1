import type {
  AuthenticationVerificationResult
} from "../../api/authentication-verification";
import { problemSummary } from "../../api/problem-response";
import { redactText } from "../../diagnostics/redaction";
import type { CredentialRequestScope } from "./credential-request-scope";

export type AuthenticationVerificationEpoch = Readonly<{
  apiOrigin: string;
  credentialRevision: number;
}>;

export type AuthenticationVerificationState =
  | Readonly<{ status: "idle" }>
  | Readonly<AuthenticationVerificationEpoch & {
      status: "invalid";
      message: string;
    }>
  | Readonly<CredentialRequestScope & { status: "running" }>
  | Readonly<AuthenticationVerificationEpoch & {
      status: "success";
      httpStatus: 204;
    }>
  | Readonly<AuthenticationVerificationEpoch & {
      status: "authentication-failure";
      httpStatus: 401;
      title: string;
    }>
  | Readonly<AuthenticationVerificationEpoch & {
      status: "problem";
      httpStatus: number;
      title: string;
    }>
  | Readonly<AuthenticationVerificationEpoch & {
      status: "malformed-response";
      httpStatus: number;
      message: string;
    }>
  | Readonly<AuthenticationVerificationEpoch & {
      status: "timeout" | "network-error";
      message: string;
    }>;

type SettledAuthenticationVerificationState = Exclude<
  AuthenticationVerificationState,
  { status: "idle" | "invalid" | "running" }
>;

export function authenticationVerificationEpoch(
  apiOrigin: string,
  credentialRevision: number
): AuthenticationVerificationEpoch {
  if (!Number.isSafeInteger(credentialRevision) || credentialRevision < 0) {
    throw new Error(
      "Authentication-verification credential revision must be a " +
      "non-negative safe integer."
    );
  }
  return Object.freeze({ apiOrigin, credentialRevision });
}

export function authenticationVerificationStateForEpoch(
  state: AuthenticationVerificationState,
  current: AuthenticationVerificationEpoch
): AuthenticationVerificationState {
  authenticationVerificationEpoch(
    current.apiOrigin,
    current.credentialRevision
  );
  if (state.status === "idle") return state;
  authenticationVerificationEpoch(state.apiOrigin, state.credentialRevision);
  return state.apiOrigin === current.apiOrigin &&
    state.credentialRevision === current.credentialRevision
    ? state
    : Object.freeze({ status: "idle" as const });
}

export function authenticationVerificationStateFromResult(
  epoch: AuthenticationVerificationEpoch,
  result: AuthenticationVerificationResult,
  secrets: readonly string[] = []
): SettledAuthenticationVerificationState {
  const admittedEpoch = authenticationVerificationEpoch(
    epoch.apiOrigin,
    epoch.credentialRevision
  );
  if (result.status === "network-error" || result.status === "timeout") {
    return Object.freeze({
      ...admittedEpoch,
      status: result.status,
      message: redactText(result.message, secrets)
    });
  }
  if (result.status === "malformed-response") {
    return Object.freeze({
      ...admittedEpoch,
      status: result.status,
      httpStatus: result.httpStatus,
      message: redactText(result.message, secrets)
    });
  }
  if (result.status === "success") {
    return Object.freeze({ ...admittedEpoch, ...result });
  }
  const title = redactText(problemSummary(result.problem), secrets);
  if (result.status === "authentication-failure") {
    return Object.freeze({
      ...admittedEpoch,
      status: result.status,
      httpStatus: result.httpStatus,
      title
    });
  }
  return Object.freeze({
    ...admittedEpoch,
    status: "problem",
    httpStatus: result.httpStatus,
    title
  });
}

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
      return `✅ Signed verification request accepted (HTTP ${verification.httpStatus}).`;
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
