import { describe, expect, it, vi } from "vitest";

import {
  CLIENT_SIGNING_DOCUMENT_MAX_UTF8_BYTES,
  ClientSigningImportError,
  type ImportedSigningCredential
} from "../../../src/auth/client-signing-credential";
import { isEd25519PublicKeyFingerprint } from "../../../src/auth/ed25519-key";
import {
  createCredentialImportRuntime,
  type CredentialImportRuntimeCapabilities
} from "../../../src/features/workspace/credential-import-runtime";
import {
  createCredentialSessionController
} from "../../../src/features/workspace/credential-session-controller";
import {
  CLIENT_SIGNING_CREDENTIAL_ID
} from "../helpers/client-signing-credential";

function imported(): ImportedSigningCredential {
  const fingerprint = "A".repeat(43);
  if (!isEd25519PublicKeyFingerprint(fingerprint)) {
    throw new Error("Invalid credential fingerprint fixture.");
  }
  return Object.freeze({
    credentialId: CLIENT_SIGNING_CREDENTIAL_ID,
    ignoredDocumentKeys: Object.freeze([]),
    principalRef: "principal:user:test-user",
    signingKey: Object.freeze({}) as CryptoKey,
    publicKeyFingerprint: fingerprint
  });
}

function deferred<Value>() {
  let resolve!: (value: Value) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<Value>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function setup({ credential = false, locked = false } = {}) {
  const controller = createCredentialSessionController();
  if (credential) {
    const attempt = controller.beginImport("installed")!;
    controller.completeImport(attempt, imported());
  }
  let currentLocked = locked;
  const effects = {
    supersedeRestore: vi.fn(),
    importClientSigningJson: vi.fn(async () => imported()),
    applyCredentialSessionChange: vi.fn(),
    keepSessionOnly: vi.fn(async () => undefined),
    resetFileInput: vi.fn(),
    requestFocus: vi.fn()
  };
  const capabilities = (): CredentialImportRuntimeCapabilities => ({
    credentialChangeIsLocked: () => currentLocked,
    ...effects
  });
  const runtime = createCredentialImportRuntime(controller, capabilities());
  return {
    controller,
    runtime,
    effects,
    setLocked(value: boolean) {
      currentLocked = value;
      runtime.updateCapabilities(capabilities());
    }
  };
}

describe("credential import runtime", () => {
  it("begins replacement effects only after controller admission", () => {
    const { controller, runtime, effects } = setup({ credential: true });

    runtime.beginReplacement();
    runtime.beginReplacement();

    expect(controller.read().importWorkflow).toEqual({
      status: "editing",
      draft: ""
    });
    expect(effects.resetFileInput).toHaveBeenCalledOnce();
    expect(effects.requestFocus).toHaveBeenCalledWith("paste");
  });

  it("cancels replacement with existing authority and focuses Replace", () => {
    const { controller, runtime, effects } = setup({ credential: true });
    runtime.beginReplacement();
    effects.resetFileInput.mockClear();
    effects.requestFocus.mockClear();

    runtime.cancel();

    expect(controller.read().importWorkflow).toEqual({ status: "closed" });
    expect(effects.resetFileInput).toHaveBeenCalledOnce();
    expect(effects.requestFocus).toHaveBeenCalledWith("replace");
  });

  it("cancels the initial import and leaves a fresh Paste target", () => {
    const { controller, runtime, effects } = setup();

    runtime.cancel();

    expect(controller.read().importWorkflow).toEqual({
      status: "editing",
      draft: ""
    });
    expect(effects.resetFileInput).toHaveBeenCalledOnce();
    expect(effects.requestFocus).toHaveBeenCalledWith("paste");
  });

  it("makes every manual command inert while credential changes are locked", () => {
    const { controller, runtime, effects } = setup({ locked: true });
    const before = controller.read();

    runtime.beginReplacement();
    runtime.editDraft("draft");
    runtime.paste("paste");
    runtime.submitDraft();
    runtime.selectFile(new File(["file"], "credential.json"));
    runtime.cancel();

    expect(controller.read()).toBe(before);
    expect(effects.supersedeRestore).not.toHaveBeenCalled();
    expect(effects.importClientSigningJson).not.toHaveBeenCalled();
    expect(effects.resetFileInput).not.toHaveBeenCalled();
    expect(effects.requestFocus).not.toHaveBeenCalled();
  });

  it("does not handle an empty paste", () => {
    const { runtime, effects } = setup();

    expect(runtime.paste("")).toBe(false);
    expect(effects.importClientSigningJson).not.toHaveBeenCalled();
  });

  it("handles one valid paste and applies success consequences in order", async () => {
    const { runtime, effects } = setup();
    const order: string[] = [];
    effects.applyCredentialSessionChange.mockImplementation(() => {
      order.push("context");
    });
    effects.resetFileInput.mockImplementation(() => order.push("reset"));
    effects.requestFocus.mockImplementation(() => order.push("focus"));
    effects.keepSessionOnly.mockImplementation(async () => {
      order.push("session-only");
    });

    expect(runtime.paste("credential-json")).toBe(true);
    await vi.waitFor(() => {
      expect(effects.keepSessionOnly).toHaveBeenCalledOnce();
    });

    expect(effects.importClientSigningJson).toHaveBeenCalledOnce();
    expect(order).toEqual(["context", "reset", "focus", "session-only"]);
  });

  it("admits only one typed submission while import is pending", () => {
    const { runtime, effects } = setup();
    effects.importClientSigningJson.mockReturnValue(new Promise(() => {}));

    expect(runtime.editDraft("credential-json")).toBe(true);
    runtime.submitDraft();
    runtime.submitDraft();

    expect(effects.importClientSigningJson).toHaveBeenCalledOnce();
  });

  it("redacts unknown importer failures while retaining the attempted draft", async () => {
    const { controller, runtime, effects } = setup();
    effects.importClientSigningJson.mockRejectedValue(
      new Error("private PEM and parser internals")
    );

    runtime.paste("inspectable draft");
    await vi.waitFor(() => {
      expect(controller.read().importWorkflow).toEqual({
        status: "editing",
        draft: "inspectable draft",
        error: "User signing credential import failed. The document could not be imported."
      });
    });
    expect(JSON.stringify(controller.read())).not.toContain("private PEM");
    expect(effects.requestFocus).toHaveBeenCalledWith("paste");
  });

  it("preserves approved credential-import failure messages", async () => {
    const { controller, runtime, effects } = setup();
    const approved = new ClientSigningImportError("invalid-document");
    effects.importClientSigningJson.mockRejectedValue(approved);

    runtime.paste("invalid document");

    await vi.waitFor(() => {
      expect(controller.read().importWorkflow).toMatchObject({
        error: approved.message
      });
    });
  });

  it("makes stale success and failure completions effect-free", async () => {
    const success = deferred<ImportedSigningCredential>();
    const first = setup();
    first.effects.importClientSigningJson.mockReturnValue(success.promise);
    first.runtime.paste("first");
    first.controller.cancelImport();
    success.resolve(imported());

    const failure = deferred<ImportedSigningCredential>();
    const second = setup();
    second.effects.importClientSigningJson.mockReturnValue(failure.promise);
    second.runtime.paste("second");
    second.controller.cancelImport();
    failure.reject(new Error("stale private failure"));
    await Promise.allSettled([success.promise, failure.promise]);
    await Promise.resolve();

    for (const effects of [first.effects, second.effects]) {
      expect(effects.applyCredentialSessionChange).not.toHaveBeenCalled();
      expect(effects.keepSessionOnly).not.toHaveBeenCalled();
      expect(effects.resetFileInput).not.toHaveBeenCalled();
      expect(effects.requestFocus).not.toHaveBeenCalled();
    }
  });

  it("makes pending importer completion inert after disposal", async () => {
    const pending = deferred<ImportedSigningCredential>();
    const { controller, runtime, effects } = setup();
    effects.importClientSigningJson.mockReturnValue(pending.promise);
    runtime.paste("pending");

    runtime.dispose();
    pending.resolve(imported());
    await pending.promise;
    await Promise.resolve();

    expect(controller.read().credential).toBeNull();
    expect(effects.applyCredentialSessionChange).not.toHaveBeenCalled();
    expect(effects.keepSessionOnly).not.toHaveBeenCalled();
    expect(effects.requestFocus).not.toHaveBeenCalled();
  });

  it("rejects oversized drafts before importer invocation", () => {
    const { controller, runtime, effects } = setup();

    expect(runtime.editDraft(
      "x".repeat(CLIENT_SIGNING_DOCUMENT_MAX_UTF8_BYTES + 1)
    )).toBe(false);

    expect(controller.read().importWorkflow).toMatchObject({
      status: "editing",
      draft: ""
    });
    expect(effects.importClientSigningJson).not.toHaveBeenCalled();
  });
});
