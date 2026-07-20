// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  browserRememberedSigningCredentialStore
} from "../../../src/auth/remembered-signing-credential";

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
    const database = versionTwoDatabase();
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
});

function versionTwoDatabase() {
  let stored: unknown = {
    key: "client-signing",
    version: 2,
    revision: 4,
    remembered: { retired: "version-2 credential" }
  };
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
      request.onupgradeneeded?.();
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
