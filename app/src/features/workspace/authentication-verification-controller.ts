import type {
  AuthenticationVerificationResult
} from "../../api/authentication-verification";
import {
  createPublishedStateController,
  type PublishedStateController
} from "../../ui/published-state-controller";
import {
  authenticationVerificationEpoch,
  authenticationVerificationStateForEpoch,
  authenticationVerificationStateFromResult,
  type AuthenticationVerificationEpoch,
  type AuthenticationVerificationState
} from "./authentication-verification-state";
import {
  sameCredentialRequestScope,
  type CredentialRequestScope
} from "./credential-request-scope";

export type AuthenticationVerificationAttempt = Readonly<{
  running: Extract<AuthenticationVerificationState, { status: "running" }>;
}>;

type PublicStateController = Pick<
  PublishedStateController<AuthenticationVerificationState>,
  "read" | "subscribe"
>;

export type AuthenticationVerificationController =
  PublicStateController & Readonly<{
    begin: (
      scope: CredentialRequestScope
    ) => AuthenticationVerificationAttempt | undefined;
    owns: (
      attempt: AuthenticationVerificationAttempt,
      currentScope: CredentialRequestScope | undefined
    ) => boolean;
    recordInvalid: (
      epoch: AuthenticationVerificationEpoch,
      message: string
    ) => AuthenticationVerificationState;
    recordResult: (
      attempt: AuthenticationVerificationAttempt,
      currentScope: CredentialRequestScope | undefined,
      result: AuthenticationVerificationResult,
      secrets?: readonly string[]
    ) => AuthenticationVerificationState | undefined;
    recordFailure: (
      attempt: AuthenticationVerificationAttempt,
      currentScope: CredentialRequestScope | undefined,
      phase: "preparation" | "port" | "response-processing"
    ) => AuthenticationVerificationState | undefined;
    reset: () => AuthenticationVerificationState;
  }>;

const idleState: AuthenticationVerificationState = Object.freeze({
  status: "idle"
});

function epochFromRunning(
  running: Extract<AuthenticationVerificationState, { status: "running" }>
): AuthenticationVerificationEpoch {
  return authenticationVerificationEpoch(
    running.apiOrigin,
    running.credentialRevision
  );
}

function ownsAttempt(
  current: AuthenticationVerificationState,
  attempt: AuthenticationVerificationAttempt,
  currentScope: CredentialRequestScope | undefined
): boolean {
  return current === attempt.running &&
    currentScope !== undefined &&
    sameCredentialRequestScope(attempt.running, currentScope);
}

export function createAuthenticationVerificationController(
  initial: AuthenticationVerificationState = idleState
): AuthenticationVerificationController {
  if (initial.status === "running") {
    throw new Error(
      "AuthenticationVerificationController initial state cannot own an " +
      "active request."
    );
  }
  if (initial.status !== "idle") {
    authenticationVerificationStateForEpoch(
      initial,
      authenticationVerificationEpoch(
        initial.apiOrigin,
        initial.credentialRevision
      )
    );
  }
  const admittedInitial: AuthenticationVerificationState =
    Object.isFrozen(initial) ? initial : Object.freeze({ ...initial })
  const state = createPublishedStateController<AuthenticationVerificationState>(
    admittedInitial
  );

  const begin = (scope: CredentialRequestScope) => {
    const current = state.read();
    if (
      current.status === "running" &&
      sameCredentialRequestScope(current, scope)
    ) return undefined;
    const running = Object.freeze({ ...scope, status: "running" as const });
    const attempt = Object.freeze({ running });
    state.publish(running);
    return attempt;
  };

  const owns = (
    attempt: AuthenticationVerificationAttempt,
    currentScope: CredentialRequestScope | undefined
  ) => ownsAttempt(state.read(), attempt, currentScope);

  const recordInvalid = (
    epoch: AuthenticationVerificationEpoch,
    message: string
  ) => {
    const admitted = authenticationVerificationEpoch(
      epoch.apiOrigin,
      epoch.credentialRevision
    );
    const invalid = Object.freeze({
      ...admitted,
      status: "invalid" as const,
      message
    });
    state.publish(invalid);
    return invalid;
  };

  const recordResult = (
    attempt: AuthenticationVerificationAttempt,
    currentScope: CredentialRequestScope | undefined,
    result: AuthenticationVerificationResult,
    secrets: readonly string[] = []
  ) => {
    if (!ownsAttempt(state.read(), attempt, currentScope)) return undefined;
    const settled = authenticationVerificationStateFromResult(
      epochFromRunning(attempt.running),
      result,
      secrets
    );
    state.publish(settled);
    return settled;
  };

  const recordFailure = (
    attempt: AuthenticationVerificationAttempt,
    currentScope: CredentialRequestScope | undefined,
    phase: "preparation" | "port" | "response-processing"
  ) => {
    if (!ownsAttempt(state.read(), attempt, currentScope)) return undefined;
    return recordInvalid(
      epochFromRunning(attempt.running),
      phase === "preparation"
        ? "Authentication verification could not be signed."
        : "Authentication verification failed."
    );
  };

  const reset = () => {
    state.revise((current) => current.status === "idle" ? current : idleState);
    return state.read();
  };

  return Object.freeze({
    read: state.read,
    subscribe: state.subscribe,
    begin,
    owns,
    recordInvalid,
    recordResult,
    recordFailure,
    reset
  });
}
