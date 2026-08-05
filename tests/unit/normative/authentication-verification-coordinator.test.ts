import { beforeAll, describe, expect, it, vi } from "vitest";

import { createApiClient } from "../../../src/api/client";
import { requirePrincipalRef } from "../../../src/api/principal-ref";
import {
  importClientSigningJson,
  type ImportedSigningCredential
} from "../../../src/auth/client-signing-credential";
import {
  createAuthenticationVerificationController
} from "../../../src/features/workspace/authentication-verification-controller";
import type { AdmittedSigningCredential } from "../../../src/features/workspace/credential-session-controller";
import {
  createAuthenticationVerificationCoordinator,
  type AuthenticationVerificationCoordinatorPorts
} from "../../../src/features/workspace/coordinators/authentication-verification-coordinator";
import {
  createSignedRequestRuntime
} from "../../../src/features/workspace/signed-request-runtime";
import { CLIENT_SIGNING_JSON } from "../helpers/client-signing-credential";

const API_ORIGIN = "https://api.example.test";

let credential: AdmittedSigningCredential;

beforeAll(async () => {
  const imported = await importClientSigningJson(CLIENT_SIGNING_JSON);
  credential = Object.freeze({
    ...imported,
    principalRef: requirePrincipalRef("test principal", imported.principalRef)
  });
});

function sessionFor(
  currentCredential: AdmittedSigningCredential | null = credential,
  revision = 1
) {
  return {
    credential: currentCredential,
    revision,
    importWorkflow: { status: "closed" as const }
  };
}

function createPorts(
  session = sessionFor(),
  order: string[] = []
): AuthenticationVerificationCoordinatorPorts {
  const controller = createAuthenticationVerificationController();
  const runtime = createSignedRequestRuntime();
  const realBegin = controller.begin;
  const realRecordInvalid = controller.recordInvalid;
  const begin = vi.fn((scope: Parameters<typeof realBegin>[0]) => {
    order.push("semantic");
    return realBegin(scope);
  });
  const recordInvalid = vi.fn((...args: Parameters<typeof realRecordInvalid>) => {
    order.push("invalid");
    return realRecordInvalid(...args);
  });

  return {
    controller: {
      begin,
      owns: controller.owns,
      recordInvalid,
      recordResult: controller.recordResult,
      recordFailure: controller.recordFailure
    },
    credentialSession: {
      read: () => session,
      requestScope: (origin) => session.credential === null
        ? undefined
        : Object.freeze({
            apiOrigin: origin,
            credentialRevision: session.revision,
            principalRef: session.credential.principalRef
          })
    },
    signedRequests: {
      cancelCurrent: vi.fn(() => {
        order.push("cancel");
        runtime.cancel("authentication-verification");
      }),
      begin: vi.fn(() => {
        order.push("request");
        return runtime.begin("authentication-verification");
      }),
      executeRead: vi.fn(async () => undefined)
    },
    signedRequestPreparer: {
      sign: vi.fn(async () => {
        throw new Error("signing should be owned by executeRead");
      })
    },
    runAuthenticationVerification: vi.fn(async () => ({
      status: "success" as const,
      httpStatus: 204 as const
    })),
    readApiClient: () => createApiClient({ nmrApiOrigin: API_ORIGIN }),
    credentialIsUsable: (
      current: ImportedSigningCredential | null,
      origin: string
    ): current is AdmittedSigningCredential =>
      current !== null && !origin.startsWith("http://")
  };
}

describe("authentication-verification coordinator", () => {
  it("constructs without effects", () => {
    const ports = createPorts();
    createAuthenticationVerificationCoordinator(ports);

    expect(ports.signedRequests.cancelCurrent).not.toHaveBeenCalled();
    expect(ports.signedRequests.begin).not.toHaveBeenCalled();
    expect(ports.signedRequests.executeRead).not.toHaveBeenCalled();
  });

  it("cancels before publishing invalid prerequisites", () => {
    const order: string[] = [];
    const ports = createPorts(sessionFor(null), order);
    const coordinator = createAuthenticationVerificationCoordinator(ports);

    coordinator.verify();

    expect(order).toEqual(["cancel", "invalid"]);
    expect(ports.signedRequests.begin).not.toHaveBeenCalled();
    expect(ports.signedRequests.executeRead).not.toHaveBeenCalled();
  });

  it("admits semantic state before allocating the request", () => {
    const order: string[] = [];
    const ports = createPorts(sessionFor(), order);
    const coordinator = createAuthenticationVerificationCoordinator(ports);

    coordinator.verify();

    expect(order).toEqual(["semantic", "request"]);
    expect(ports.signedRequests.executeRead).toHaveBeenCalledOnce();
  });

  it("suppresses a same-scope duplicate synchronously", () => {
    const ports = createPorts();
    const coordinator = createAuthenticationVerificationCoordinator(ports);

    coordinator.verify();
    coordinator.verify();

    expect(ports.signedRequests.begin).toHaveBeenCalledOnce();
    expect(ports.signedRequests.executeRead).toHaveBeenCalledOnce();
  });
});
