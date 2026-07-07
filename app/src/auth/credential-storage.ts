const STORAGE_PREFIX = "nmr-gui-v1.auth";

export const AUTH_STORAGE_KEYS = {
  keyId: `${STORAGE_PREFIX}.key-id`,
  privateSeedHex: `${STORAGE_PREFIX}.private-seed-hex`,
  verboseLogging: `${STORAGE_PREFIX}.verbose-logging`
} as const;

export type RememberedCredential = {
  keyId: string;
  privateSeedHex: string;
};

export function readRememberedCredential(storage = safeLocalStorage()): RememberedCredential {
  try {
    if (storage === null) {
      return { keyId: "", privateSeedHex: "" };
    }
    return {
      keyId: storage.getItem(AUTH_STORAGE_KEYS.keyId) ?? "",
      privateSeedHex: storage.getItem(AUTH_STORAGE_KEYS.privateSeedHex) ?? ""
    };
  } catch {
    return { keyId: "", privateSeedHex: "" };
  }
}

export function writeRememberedCredential(
  credential: RememberedCredential,
  storage = safeLocalStorage()
): void {
  try {
    if (storage === null) {
      return;
    }
    storage.setItem(AUTH_STORAGE_KEYS.keyId, credential.keyId);
    storage.setItem(AUTH_STORAGE_KEYS.privateSeedHex, credential.privateSeedHex);
  } catch {
    // Storage is an optional browser convenience. Credential entry still works
    // for the current session when persistence is blocked or full.
  }
}

export function forgetRememberedCredential(storage = safeLocalStorage()): void {
  try {
    if (storage === null) {
      return;
    }
    storage.removeItem(AUTH_STORAGE_KEYS.keyId);
    storage.removeItem(AUTH_STORAGE_KEYS.privateSeedHex);
  } catch {
    // Best-effort cleanup; callers still clear in-memory credential state.
  }
}

export function readVerboseLogging(storage = safeLocalStorage()): boolean {
  try {
    return storage?.getItem(AUTH_STORAGE_KEYS.verboseLogging) === "true";
  } catch {
    return false;
  }
}

export function writeVerboseLogging(
  enabled: boolean,
  storage = safeLocalStorage()
): void {
  try {
    if (storage === null) {
      return;
    }
    storage.setItem(AUTH_STORAGE_KEYS.verboseLogging, enabled ? "true" : "false");
  } catch {
    // Verbose logging is optional developer convenience; the UI still works
    // when storage is unavailable.
  }
}

function safeLocalStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
