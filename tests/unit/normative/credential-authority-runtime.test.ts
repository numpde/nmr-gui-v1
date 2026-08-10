import { beforeAll, describe, expect, it, vi } from "vitest";

import {
  importClientSigningJson,
  type ImportedSigningCredential
} from "../../../src/auth/client-signing-credential";
import {
  createCredentialAuthorityRuntime
} from "../../../src/features/workspace/credential-authority-runtime";
import {
  createCredentialSessionController,
  type AdmittedSigningCredential
} from "../../../src/features/workspace/credential-session-controller";
import { CLIENT_SIGNING_JSON } from "../helpers/client-signing-credential";

let credential: ImportedSigningCredential;

beforeAll(async () => {
  credential = await importClientSigningJson(CLIENT_SIGNING_JSON);
});

function setup(controller = createCredentialSessionController()) {
  let locked = false;
  const persistence = {
    remember: vi.fn(async () => undefined),
    keepSessionOnly: vi.fn(async () => undefined),
    forget: vi.fn(async () => true)
  };
  const applySessionChange = vi.fn();
  const applyForgottenCredentialConsequences = vi.fn();
  const runtime = createCredentialAuthorityRuntime({
    controller,
    persistence,
    credentialChangeIsLocked: () => locked,
    applySessionChange,
    applyForgottenCredentialConsequences
  });
  return {
    controller,
    runtime,
    persistence,
    applySessionChange,
    applyForgottenCredentialConsequences,
    setLocked(next: boolean) { locked = next; }
  };
}

function restore(test: ReturnType<typeof setup>): AdmittedSigningCredential {
  expect(test.runtime.restore(credential)).toBe(true);
  const restored = test.controller.read().credential;
  if (restored === null) throw new Error("Expected restored credential.");
  return restored;
}

describe("Credential-authority runtime", () => {
  it("constructs inertly with a frozen command surface", () => {
    const test = setup();

    expect(Object.isFrozen(test.runtime)).toBe(true);
    expect(test.controller.read().credential).toBeNull();
    expect(test.persistence.remember).not.toHaveBeenCalled();
    expect(test.persistence.keepSessionOnly).not.toHaveBeenCalled();
    expect(test.persistence.forget).not.toHaveBeenCalled();
  });

  it("applies only an admitted browser restore", () => {
    const test = setup();

    test.setLocked(true);
    expect(test.runtime.restore(credential)).toBe(false);
    test.setLocked(false);

    expect(test.runtime.restore(credential)).toBe(true);
    expect(test.applySessionChange).toHaveBeenCalledOnce();
    expect(test.applySessionChange.mock.calls[0]?.[0].reason).toBe(
      "browser-restore"
    );
    expect(test.runtime.restore(credential)).toBe(false);
    expect(test.applySessionChange).toHaveBeenCalledOnce();
  });

  it("admits Remember and Keep session-only only for exact live authority", () => {
    const test = setup();
    const current = restore(test);

    test.runtime.remember();
    test.runtime.keepSessionOnly({ ...current });
    test.runtime.keepSessionOnly(current);

    expect(test.persistence.remember).toHaveBeenCalledWith(current);
    expect(test.persistence.keepSessionOnly).toHaveBeenCalledOnce();
    expect(test.persistence.keepSessionOnly).toHaveBeenCalledWith(current);

    test.setLocked(true);
    test.runtime.remember();
    test.runtime.keepSessionOnly(current);
    expect(test.persistence.remember).toHaveBeenCalledOnce();
    expect(test.persistence.keepSessionOnly).toHaveBeenCalledOnce();
  });

  it("removes durable authority before the exact live credential", async () => {
    const test = setup();
    const current = restore(test);
    const order: string[] = [];
    test.persistence.forget.mockImplementation(async () => {
      order.push("durable");
      expect(test.controller.read().credential).toBe(current);
      return true;
    });
    test.applySessionChange.mockImplementation(() => order.push("session"));
    test.applyForgottenCredentialConsequences.mockImplementation(() => {
      order.push("browser-consequences");
    });

    await test.runtime.forget();

    expect(order).toEqual(["durable", "session", "browser-consequences"]);
    expect(test.controller.read().credential).toBeNull();
  });

  it("retains live authority when durable removal fails or becomes stale", async () => {
    const failed = setup();
    const failedCredential = restore(failed);
    failed.persistence.forget.mockResolvedValue(false);
    await failed.runtime.forget();
    expect(failed.controller.read().credential).toBe(failedCredential);
    expect(failed.applyForgottenCredentialConsequences).not.toHaveBeenCalled();

    const stale = setup();
    const staleCredential = restore(stale);
    const restoreChangeCount = stale.applySessionChange.mock.calls.length;
    let release!: (removed: boolean) => void;
    stale.persistence.forget.mockImplementation(() => new Promise((resolve) => {
      release = resolve;
    }));
    const operation = stale.runtime.forget();
    stale.controller.forgetCredential(staleCredential);
    release(true);
    await operation;
    expect(stale.applySessionChange).toHaveBeenCalledTimes(restoreChangeCount);
    expect(stale.applyForgottenCredentialConsequences).not.toHaveBeenCalled();
  });

  it("keeps live authority when a credential lock appears during deletion", async () => {
    const test = setup();
    const current = restore(test);
    let release!: (removed: boolean) => void;
    test.persistence.forget.mockImplementation(() => new Promise((resolve) => {
      release = resolve;
    }));

    const operation = test.runtime.forget();
    test.setLocked(true);
    release(true);
    await operation;

    expect(test.controller.read().credential).toBe(current);
    expect(test.applyForgottenCredentialConsequences).not.toHaveBeenCalled();
  });
});
