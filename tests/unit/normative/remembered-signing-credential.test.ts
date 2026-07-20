// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  browserRememberedSigningCredentialStore
} from "../../../src/auth/remembered-signing-credential";
import {
  importClientSigningJson
} from "../../../src/auth/client-signing-credential";
import {
  CLIENT_SIGNING_JSON
} from "../helpers/client-signing-credential";

const indexedDbDescriptor = Object.getOwnPropertyDescriptor(
  globalThis,
  "indexedDB"
);

afterEach(() => {
  if (indexedDbDescriptor === undefined) {
    Reflect.deleteProperty(globalThis, "indexedDB");
  } else {
    Object.defineProperty(globalThis, "indexedDB", indexedDbDescriptor);
  }
});

describe("remembered signing credential storage", () => {
  it("replaces the retired version-2 credential store during upgrade", async () => {
    const database = databaseFixture({
      key: "client-signing",
      version: 2,
      revision: 4,
      remembered: { retired: "version-2 credential" }
    }, true);
    Object.defineProperty(globalThis, "indexedDB", {
      configurable: true,
      value: { open: database.open }
    });

    await expect(browserRememberedSigningCredentialStore.read())
      .resolves.toEqual({ revision: 0, remembered: null });

    expect(database.open).toHaveBeenCalledWith("nmr-gui-v1", 3);
    expect(database.deleteObjectStore)
      .toHaveBeenCalledWith("remembered-credentials");
    expect(database.createObjectStore).toHaveBeenCalledWith(
      "remembered-credentials",
      { keyPath: "key" }
    );
    expect(database.put).toHaveBeenCalledWith({
      key: "client-signing",
      version: 3,
      revision: 0,
      remembered: null
    });
  });

  it("rejects forged key capabilities and malformed identity metadata", async () => {
    const imported = await importClientSigningJson(CLIENT_SIGNING_JSON);
    const stored = {
      apiOrigin: "https://api.example.test",
      credentialId: imported.credentialId,
      principalRef: imported.principalRef,
      publicKeyFingerprint: imported.publicKeyFingerprint,
      signingKey: imported.signingKey
    };
    const malformedRecords = [
      {
        ...stored,
        signingKey: {
          algorithm: { name: "Ed25519" },
          extractable: false,
          type: "private",
          usages: ["sign"]
        }
      },
      { ...stored, publicKeyFingerprint: "not-a-key-fingerprint" }
    ];

    for (const remembered of malformedRecords) {
      const database = databaseFixture({
        key: "client-signing",
        version: 3,
        revision: 1,
        remembered
      });
      Object.defineProperty(globalThis, "indexedDB", {
        configurable: true,
        value: { open: database.open }
      });

      await expect(browserRememberedSigningCredentialStore.read()).rejects
        .toThrow(
          "Only an HTTPS-scoped non-extractable Ed25519 signing credential can be remembered."
        );
    }
  });

  it("restores a structured-cloned native signing key", async () => {
    const imported = await importClientSigningJson(CLIENT_SIGNING_JSON);
    const restoredSigningKey = structuredClone(imported.signingKey);
    const database = databaseFixture({
      key: "client-signing",
      version: 3,
      revision: 1,
      remembered: {
        apiOrigin: "https://api.example.test",
        credentialId: imported.credentialId,
        principalRef: imported.principalRef,
        publicKeyFingerprint: imported.publicKeyFingerprint,
        signingKey: restoredSigningKey
      }
    });
    Object.defineProperty(globalThis, "indexedDB", {
      configurable: true,
      value: { open: database.open }
    });

    expect(restoredSigningKey).not.toBe(imported.signingKey);
    await expect(browserRememberedSigningCredentialStore.read()).resolves
      .toMatchObject({
        revision: 1,
        remembered: {
          apiOrigin: "https://api.example.test",
          credential: {
            credentialId: imported.credentialId,
            principalRef: imported.principalRef,
            publicKeyFingerprint: imported.publicKeyFingerprint,
            signingKey: restoredSigningKey
          }
        }
      });
  });
});

function databaseFixture(initial: unknown, upgrade = false) {
  let stored: unknown = initial;
  const put = vi.fn((value: unknown) => {
    stored = value;
  });
  const deleteObjectStore = vi.fn(() => {
    stored = undefined;
  });
  const createObjectStore = vi.fn(() => ({ put }));
  const database = {
    close: vi.fn(),
    createObjectStore,
    deleteObjectStore,
    objectStoreNames: {
      contains: vi.fn(() => true)
    },
    transaction: vi.fn(() => {
      const transaction = {
        error: null,
        onabort: null as (() => void) | null,
        oncomplete: null as (() => void) | null,
        onerror: null as (() => void) | null,
        objectStore: () => ({
          get: () => {
            const request = {
              error: null,
              onerror: null as (() => void) | null,
              onsuccess: null as (() => void) | null,
              result: undefined as unknown
            };
            queueMicrotask(() => {
              request.result = stored;
              request.onsuccess?.();
              transaction.oncomplete?.();
            });
            return request;
          }
        })
      };
      return transaction;
    })
  };
  const open = vi.fn(() => {
    const request = {
      error: null,
      onblocked: null as (() => void) | null,
      onerror: null as (() => void) | null,
      onsuccess: null as (() => void) | null,
      onupgradeneeded: null as (() => void) | null,
      result: database
    };
    queueMicrotask(() => {
      if (upgrade) request.onupgradeneeded?.();
      request.onsuccess?.();
    });
    return request;
  });
  return {
    createObjectStore,
    deleteObjectStore,
    open,
    put
  };
}
