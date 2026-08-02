import { describe, expect, it } from "vitest";

import {
  createAuthenticationVerificationController,
  type AuthenticationVerificationAttempt
} from "../../../src/features/workspace/authentication-verification-controller";
import {
  authenticationVerificationEpoch,
  type AuthenticationVerificationState
} from "../../../src/features/workspace/authentication-verification-state";
import type {
  CredentialRequestScope
} from "../../../src/features/workspace/credential-request-scope";
import { principalRef } from "../helpers/public-api-refs";

const SCOPE: CredentialRequestScope = Object.freeze({
  apiOrigin: "https://api.example.test",
  credentialRevision: 1,
  principalRef: principalRef("principal:user:test-user")
});

describe("AuthenticationVerificationController", () => {
  it("publishes one exact running attempt and rejects a duplicate", () => {
    const controller = createAuthenticationVerificationController();
    const attempt = controller.begin(SCOPE)!;

    expect(Object.keys(attempt)).toEqual(["running"]);
    expect(controller.read()).toBe(attempt.running);
    expect(controller.owns(attempt, SCOPE)).toBe(true);
    expect(controller.begin(SCOPE)).toBeUndefined();
  });

  it("lets another credential scope supersede obsolete running authority", () => {
    const controller = createAuthenticationVerificationController();
    const first = controller.begin(SCOPE)!;
    const nextScope = Object.freeze({ ...SCOPE, credentialRevision: 2 });
    const second = controller.begin(nextScope)!;

    expect(controller.owns(first, SCOPE)).toBe(false);
    expect(controller.owns(second, nextScope)).toBe(true);
  });

  it("requires exact running identity and current credential scope", () => {
    const controller = createAuthenticationVerificationController();
    const attempt = controller.begin(SCOPE)!;
    const forged = Object.freeze({
      running: Object.freeze({ ...attempt.running })
    }) as AuthenticationVerificationAttempt;

    expect(controller.owns(forged, SCOPE)).toBe(false);
    expect(controller.owns(attempt, undefined)).toBe(false);
    expect(controller.owns(
      attempt,
      Object.freeze({ ...SCOPE, credentialRevision: 2 })
    )).toBe(false);
  });

  it("settles only the exact active result and ends ownership", () => {
    const controller = createAuthenticationVerificationController();
    const stale = controller.begin(SCOPE)!;
    const currentScope = Object.freeze({ ...SCOPE, credentialRevision: 2 });
    const current = controller.begin(currentScope)!;
    let notifications = 0;
    controller.subscribe(() => notifications++);

    expect(controller.recordResult(stale, SCOPE, {
      status: "success",
      httpStatus: 204
    })).toBeUndefined();
    expect(notifications).toBe(0);
    expect(controller.recordResult(current, currentScope, {
      status: "success",
      httpStatus: 204
    })).toMatchObject({ status: "success", httpStatus: 204 });
    expect(controller.owns(current, currentScope)).toBe(false);
    expect(notifications).toBe(1);
  });

  it("keeps stale failures inert and classifies admitted phases", () => {
    const controller = createAuthenticationVerificationController();
    const preparation = controller.begin(SCOPE)!;
    expect(controller.recordFailure(preparation, SCOPE, "preparation"))
      .toMatchObject({
        status: "invalid",
        message: "Authentication verification could not be signed."
      });

    for (const phase of ["port", "response-processing"] as const) {
      const attempt = controller.begin(SCOPE)!;
      expect(controller.recordFailure(attempt, SCOPE, phase)).toMatchObject({
        status: "invalid",
        message: "Authentication verification failed."
      });
      expect(controller.recordFailure(attempt, SCOPE, phase)).toBeUndefined();
    }
  });

  it("records correlated prerequisite failure", () => {
    const controller = createAuthenticationVerificationController();
    const epoch = authenticationVerificationEpoch(SCOPE.apiOrigin, 9);
    expect(controller.recordInvalid(epoch, "Credential required.")).toEqual({
      ...epoch,
      status: "invalid",
      message: "Credential required."
    });
  });

  it("resets once and rejects injected running authority", () => {
    const controller = createAuthenticationVerificationController();
    controller.recordInvalid(
      authenticationVerificationEpoch(SCOPE.apiOrigin, 1),
      "Invalid"
    );
    let notifications = 0;
    controller.subscribe(() => notifications++);

    expect(controller.reset()).toEqual({ status: "idle" });
    expect(controller.reset()).toEqual({ status: "idle" });
    expect(notifications).toBe(1);

    const running: AuthenticationVerificationState = {
      ...SCOPE,
      status: "running"
    };
    expect(() => createAuthenticationVerificationController(running))
      .toThrow("initial state cannot own an active request");
  });

  it("does not expose generic state mutation", () => {
    const controller = createAuthenticationVerificationController();
    expect("publish" in controller).toBe(false);
    expect("revise" in controller).toBe(false);
  });
});
