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
  let activePersistenceLocked = false;
  const persistence = {
    remember: vi.fn(async () => undefined),
    removeSavedCopy: vi.fn(async () => undefined),
    findRememberedCredential: vi.fn(),
    credentialSelected: vi.fn(),
    removeRememberedCredential: vi.fn(async () => undefined),
    forget: vi.fn(async () => true)
  };
  const applySessionChange = vi.fn();
  const applyForgottenCredentialConsequences = vi.fn();
  const runtime = createCredentialAuthorityRuntime({
    controller,
    persistence,
    credentialChangeIsLocked: () => locked,
    activeCredentialPersistenceIsLocked: () =>
      locked || activePersistenceLocked,
    applySessionChange,
    applyForgottenCredentialConsequences
  });
  return {
    controller,
    runtime,
    persistence,
    applySessionChange,
    applyForgottenCredentialConsequences,
    setLocked(next: boolean) { locked = next; },
    setActivePersistenceLocked(next: boolean) {
      activePersistenceLocked = next;
    }
  };
}

function selectSaved(test: ReturnType<typeof setup>): AdmittedSigningCredential {
  test.persistence.findRememberedCredential.mockReturnValue({ apiOrigin: "https://api.example.test", credential });
  expect(test.runtime.selectRemembered(credential.credentialId, credential.publicKeyFingerprint)).toBe(true);
  const selected = test.controller.read().credential;
  if (selected === null) throw new Error("Expected selected credential.");
  return selected;
}

describe("Credential-authority runtime", () => {
  it("constructs inertly with a frozen command surface", () => {
    const test = setup();

    expect(Object.isFrozen(test.runtime)).toBe(true);
    expect(test.controller.read().credential).toBeNull();
    expect(test.persistence.remember).not.toHaveBeenCalled();
    expect(test.persistence.removeSavedCopy).not.toHaveBeenCalled();
    expect(test.persistence.forget).not.toHaveBeenCalled();
  });

  it("requires an unlocked explicit selection to put a saved credential in use", () => {
    const test = setup();
    test.persistence.findRememberedCredential.mockReturnValue({ apiOrigin: "https://api.example.test", credential });
    test.setLocked(true);
    expect(test.runtime.selectRemembered(credential.credentialId, credential.publicKeyFingerprint)).toBe(false);
    expect(test.controller.read().credential).toBeNull();
    expect(test.applySessionChange).not.toHaveBeenCalled();
    test.setLocked(false);
    expect(test.runtime.selectRemembered(credential.credentialId, credential.publicKeyFingerprint)).toBe(true);
    expect(test.applySessionChange.mock.calls[0]?.[0].reason).toBe("browser-selection");
  });

  it("selects and removes only a credential still present in browser storage", () => {
    const test = setup();
    test.setActivePersistenceLocked(true);
    const remembered = {
      apiOrigin: "https://api.example.test",
      credential
    };
    test.persistence.findRememberedCredential.mockReturnValue(remembered);

    expect(test.runtime.selectRemembered(
      credential.credentialId,
      credential.publicKeyFingerprint
    )).toBe(true);
    expect(test.applySessionChange.mock.calls[0]?.[0].reason).toBe(
      "browser-selection"
    );
    expect(test.persistence.credentialSelected).toHaveBeenCalledWith(credential);
    test.runtime.removeRemembered(
      credential.credentialId,
      credential.publicKeyFingerprint
    );
    expect(test.persistence.removeRememberedCredential).toHaveBeenCalledWith({
      apiOrigin: remembered.apiOrigin,
      credentialId: credential.credentialId,
      publicKeyFingerprint: credential.publicKeyFingerprint
    });

    test.persistence.findRememberedCredential.mockReturnValue(undefined);
    expect(test.runtime.selectRemembered(
      credential.credentialId,
      credential.publicKeyFingerprint
    )).toBe(false);
    expect(test.persistence.removeRememberedCredential).toHaveBeenCalledOnce();
  });

  it("admits Remember and saved-copy removal only for exact live authority", () => {
    const test = setup();
    const current = selectSaved(test);

    test.runtime.remember({ ...current });
    test.runtime.remember(current);
    test.runtime.removeSavedCopy({ ...current });
    test.runtime.removeSavedCopy(current);

    expect(test.persistence.remember).toHaveBeenCalledWith(current);
    expect(test.persistence.remember).toHaveBeenCalledOnce();
    expect(test.persistence.removeSavedCopy).toHaveBeenCalledOnce();
    expect(test.persistence.removeSavedCopy).toHaveBeenCalledWith(current);

    test.setActivePersistenceLocked(true);
    test.runtime.remember(current);
    test.runtime.removeSavedCopy(current);
    expect(test.persistence.remember).toHaveBeenCalledOnce();
    expect(test.persistence.removeSavedCopy).toHaveBeenCalledOnce();
  });

  it("removes durable authority before the exact live credential", async () => {
    const test = setup();
    const current = selectSaved(test);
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

    await test.runtime.forget(current);

    expect(order).toEqual(["durable", "session", "browser-consequences"]);
    expect(test.controller.read().credential).toBeNull();
  });

  it("retains live authority when durable removal fails or becomes stale", async () => {
    const failed = setup();
    const failedCredential = selectSaved(failed);
    failed.persistence.forget.mockResolvedValue(false);
    await failed.runtime.forget(failedCredential);
    expect(failed.controller.read().credential).toBe(failedCredential);
    expect(failed.applyForgottenCredentialConsequences).not.toHaveBeenCalled();

    const stale = setup();
    const staleCredential = selectSaved(stale);
    const selectionChangeCount = stale.applySessionChange.mock.calls.length;
    let release!: (removed: boolean) => void;
    stale.persistence.forget.mockImplementation(() => new Promise((resolve) => {
      release = resolve;
    }));
    await stale.runtime.forget({ ...staleCredential });
    expect(stale.persistence.forget).not.toHaveBeenCalled();
    const operation = stale.runtime.forget(staleCredential);
    stale.controller.forgetCredential(staleCredential);
    release(true);
    await operation;
    expect(stale.applySessionChange).toHaveBeenCalledTimes(selectionChangeCount);
    expect(stale.applyForgottenCredentialConsequences).not.toHaveBeenCalled();
  });

  it("keeps live authority when persistence locks before or during deletion", async () => {
    const test = setup();
    const current = selectSaved(test);
    test.setActivePersistenceLocked(true);
    await test.runtime.forget(current);
    expect(test.persistence.forget).not.toHaveBeenCalled();
    test.setActivePersistenceLocked(false);
    let release!: (removed: boolean) => void;
    test.persistence.forget.mockImplementation(() => new Promise((resolve) => {
      release = resolve;
    }));

    const operation = test.runtime.forget(current);
    test.setLocked(true);
    release(true);
    await operation;

    expect(test.controller.read().credential).toBe(current);
    expect(test.applyForgottenCredentialConsequences).not.toHaveBeenCalled();

    const active = setup();
    const activeCredential = selectSaved(active);
    let releaseActive!: (removed: boolean) => void;
    active.persistence.forget.mockImplementation(() => new Promise((resolve) => {
      releaseActive = resolve;
    }));
    const activeOperation = active.runtime.forget(activeCredential);
    active.setActivePersistenceLocked(true);
    releaseActive(true);
    await activeOperation;

    expect(active.controller.read().credential).toBe(activeCredential);
    expect(active.applyForgottenCredentialConsequences).not.toHaveBeenCalled();
  });
});
