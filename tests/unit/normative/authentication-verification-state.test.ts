import { authenticationVerificationMessage } from "../../../src/features/workspace/authentication-verification-presentation";
import { describe, expect, it } from "vitest";

import type {
  AuthenticationVerificationResult
} from "../../../src/api/authentication-verification";
import {
  authenticationVerificationEpoch,
  authenticationVerificationStateForEpoch,
  authenticationVerificationStateFromResult,
  type AuthenticationVerificationState
} from "../../../src/features/workspace/authentication-verification-state";
import { principalRef } from "../helpers/public-api-refs";

const EPOCH = authenticationVerificationEpoch(
  "https://api.example.test",
  3
);

describe("authentication verification state", () => {
  it("retains exact epoch evidence and hides drift", () => {
    const success = authenticationVerificationStateFromResult(EPOCH, {
      status: "success",
      httpStatus: 204
    });

    expect(authenticationVerificationStateForEpoch(success, EPOCH))
      .toBe(success);
    expect(authenticationVerificationStateForEpoch(
      success,
      authenticationVerificationEpoch("https://other-api.example.test", 3)
    )).toEqual({ status: "idle" });
    expect(authenticationVerificationStateForEpoch(
      success,
      authenticationVerificationEpoch(EPOCH.apiOrigin, 4)
    )).toEqual({ status: "idle" });
    const idle = Object.freeze({ status: "idle" as const });
    expect(authenticationVerificationStateForEpoch(idle, EPOCH)).toBe(idle);
  });

  it("maps success, authentication failure, and ordinary problems", () => {
    expect(authenticationVerificationStateFromResult(EPOCH, {
      status: "success",
      httpStatus: 204
    })).toMatchObject({ ...EPOCH, status: "success", httpStatus: 204 });
    expect(authenticationVerificationStateFromResult(
      EPOCH,
      authenticationFailure("Bad credential")
    )).toMatchObject({
      ...EPOCH,
      status: "authentication-failure",
      httpStatus: 401,
      title: "Bad credential"
    });
    expect(authenticationVerificationStateFromResult(
      EPOCH,
      ordinaryProblem(503, "Unavailable")
    )).toMatchObject({
      ...EPOCH,
      status: "problem",
      httpStatus: 503,
      title: "Unavailable"
    });
  });

  it("maps malformed, timeout, and network outcomes with redaction", () => {
    const secret = "private-token";
    for (const result of [
      {
        status: "malformed-response" as const,
        httpStatus: 204,
        reason: "cache-control" as const,
        message: `Malformed ${secret}`
      },
      { status: "timeout" as const, message: `Timeout ${secret}` },
      { status: "network-error" as const, message: `Network ${secret}` }
    ]) {
      const state = authenticationVerificationStateFromResult(
        EPOCH,
        result,
        [secret]
      );
      expect(JSON.stringify(state)).not.toContain(secret);
      expect(Object.isFrozen(state)).toBe(true);
    }
    const problem = authenticationVerificationStateFromResult(
      EPOCH,
      ordinaryProblem(500, `Problem ${secret}`),
      [secret]
    );
    expect(problem.status === "problem" ? problem.title : "")
      .not.toContain(secret);
  });

  it("preserves exact user-visible messages", () => {
    const states: AuthenticationVerificationState[] = [
      { status: "idle" },
      {
        ...EPOCH,
        status: "running",
        principalRef: principalRef("principal:user:test")
      },
      { ...EPOCH, status: "invalid", message: "Invalid credential." },
      { ...EPOCH, status: "success", httpStatus: 204 },
      {
        ...EPOCH,
        status: "authentication-failure",
        httpStatus: 401,
        title: "Authentication failed"
      },
      { ...EPOCH, status: "problem", httpStatus: 503, title: "Unavailable" },
      {
        ...EPOCH,
        status: "malformed-response",
        httpStatus: 204,
        message: "Malformed"
      },
      { ...EPOCH, status: "network-error", message: "Network" },
      { ...EPOCH, status: "timeout", message: "Timeout" }
    ];
    expect(states.map(authenticationVerificationMessage)).toEqual([
      undefined,
      "Verifying signed request.",
      "Invalid credential.",
      "Signed verification request accepted (HTTP 204).",
      "Verification request rejected (HTTP 401): Authentication failed",
      "Verification request failed (HTTP 503): Unavailable",
      "Verification response did not match the API contract (HTTP 204).",
      "Verification request failed before a response was received.",
      "Verification request timed out before a response was received."
    ]);
  });

  it("rejects invalid or exhausted epoch revisions", () => {
    for (const revision of [-1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1]) {
      expect(() => authenticationVerificationEpoch(EPOCH.apiOrigin, revision))
        .toThrow("non-negative safe integer");
    }
    expect(Object.isFrozen(EPOCH)).toBe(true);
  });
});

function authenticationFailure(
  title: string
): AuthenticationVerificationResult {
  return {
    status: "authentication-failure",
    httpStatus: 401,
    problem: { status: 401, title },
    problemSource: "fallback"
  };
}

function ordinaryProblem(
  httpStatus: number,
  title: string
): AuthenticationVerificationResult {
  return {
    status: "problem",
    httpStatus,
    problem: { status: httpStatus, title },
    problemSource: "fallback"
  };
}
