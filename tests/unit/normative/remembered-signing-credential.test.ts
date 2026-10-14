// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  browserRememberedSigningCredentialStore,
  rememberedSigningCredentialIdentity
} from "../../../src/auth/remembered-signing-credential";
import {
  importClientSigningJson
} from "../../../src/auth/client-signing-credential";
import {
  CLIENT_SIGNING_JSON,
  credentialRef
} from "../helpers/client-signing-credential";
import { principalRef } from "../helpers/public-api-refs";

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
  it("remembers multiple credentials and removes only the selected identity", async () => {
    const credential = await importClientSigningJson(CLIENT_SIGNING_JSON);
    const first = { apiOrigin: "https://api.example.test", credential };
    const second = {
      apiOrigin: first.apiOrigin,
      credential: {
        ...credential,
        credentialId: credentialRef("credential:user:key:v1:51375897995b2e790bddd7dc18a1da4da2d987748d174e0b3408846c6c2e9264"),
        principalRef: principalRef("principal:user:other-user")
      }
    };
    const database = databaseFixture({
      key: "client-signing",
      version: 5,
      revision: 0,
      credentials: []
    });
    Object.defineProperty(globalThis, "indexedDB", {
      configurable: true,
      value: { open: database.open }
    });

    await expect(browserRememberedSigningCredentialStore.remember(0, first))
      .resolves.toMatchObject({
        kind: "applied",
        snapshot: {
          revision: 1,
          credentials: [{ apiOrigin: first.apiOrigin }]
        }
      });
    await expect(browserRememberedSigningCredentialStore.remember(1, second))
      .resolves.toMatchObject({
        kind: "applied",
        snapshot: {
          revision: 2,
          credentials: [
            { apiOrigin: first.apiOrigin },
            { apiOrigin: second.apiOrigin }
          ]
        }
      });
    const writesAfterBothCredentials = database.put.mock.calls.length;
    await expect(browserRememberedSigningCredentialStore.remove(
      1,
      rememberedSigningCredentialIdentity(first)
    )).resolves.toMatchObject({
      kind: "conflict",
      snapshot: { revision: 2, credentials: [{}, {}] }
    });
    expect(database.put).toHaveBeenCalledTimes(writesAfterBothCredentials);
    await expect(browserRememberedSigningCredentialStore.remove(
      2,
      rememberedSigningCredentialIdentity(first)
    )).resolves.toMatchObject({
      kind: "applied",
      snapshot: {
        revision: 3,
        credentials: [{ apiOrigin: second.apiOrigin }]
      }
    });
  });

  it("opens a separate v2 store without reading or erasing earlier credential entries", async () => {
    const database = databaseFixture({ oldCredential: true }, 4);
    Object.defineProperty(globalThis, "indexedDB", {
      configurable: true, value: { open: database.open }
    });
    await expect(browserRememberedSigningCredentialStore.read()).resolves.toEqual({
      revision: 0, credentials: []
    });
    expect(database.open).toHaveBeenCalledWith("nmr-gui-v1", 5);
    expect(database.deleteObjectStore).not.toHaveBeenCalled();
    expect(database.createObjectStore).toHaveBeenCalledWith("remembered-v2-credentials", { keyPath: "key" });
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
        version: 5,
        revision: 1,
        credentials: [remembered]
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
      version: 5,
      revision: 1,
      credentials: [{
        apiOrigin: "https://api.example.test",
        credentialId: imported.credentialId,
        principalRef: imported.principalRef,
        publicKeyFingerprint: imported.publicKeyFingerprint,
        signingKey: restoredSigningKey
      }]
    });
    Object.defineProperty(globalThis, "indexedDB", {
      configurable: true,
      value: { open: database.open }
    });

    expect(restoredSigningKey).not.toBe(imported.signingKey);
    await expect(browserRememberedSigningCredentialStore.read()).resolves
      .toMatchObject({
        revision: 1,
        credentials: [{
          apiOrigin: "https://api.example.test",
          credential: {
            credentialId: imported.credentialId,
            principalRef: imported.principalRef,
            publicKeyFingerprint: imported.publicKeyFingerprint,
            signingKey: restoredSigningKey
          }
        }]
      });
  });
});

function databaseFixture(initial: unknown, oldVersion?: number) {
  let stored: unknown = initial;
  let upgradeAborted = false;
  const abort = vi.fn(() => { upgradeAborted = true; });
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
    transaction: vi.fn((_storeName: string) => {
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
              queueMicrotask(() => transaction.oncomplete?.());
            });
            return request;
          },
          put: (value: unknown) => {
            put(value);
          }
        })
      };
      return transaction;
    })
  };
  const open = vi.fn(() => {
    upgradeAborted = false;
    const upgradeTransaction = {
      abort,
      objectStore: () => ({
        get: () => {
          const read = {
            error: null,
            onerror: null as (() => void) | null,
            onsuccess: null as (() => void) | null,
            result: undefined as unknown
          };
          queueMicrotask(() => {
            read.result = stored;
            read.onsuccess?.();
          });
          return read;
        },
        put
      })
    };
    const request = {
      error: null,
      onblocked: null as (() => void) | null,
      onerror: null as (() => void) | null,
      onsuccess: null as (() => void) | null,
      onupgradeneeded: null as ((event: IDBVersionChangeEvent) => void) | null,
      result: database,
      transaction: upgradeTransaction
    };
    queueMicrotask(() => {
      if (oldVersion !== undefined) {
        request.onupgradeneeded?.({ oldVersion } as IDBVersionChangeEvent);
        queueMicrotask(() => {
          if (upgradeAborted) request.onerror?.();
          else request.onsuccess?.();
        });
      } else {
        request.onsuccess?.();
      }
    });
    return request;
  });
  return {
    createObjectStore,
    deleteObjectStore,
    abort,
    open,
    put
  };
}
