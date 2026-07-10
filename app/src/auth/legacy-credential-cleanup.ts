const LEGACY_CREDENTIAL_STORAGE_KEYS = [
  "nmr-gui-v1.auth.key-id",
  "nmr-gui-v1.auth.private-seed-hex"
] as const;

export function clearLegacyCredentialStorage(
  storage = safeLocalStorage()
): void {
  if (storage === null) {
    return;
  }

  for (const key of LEGACY_CREDENTIAL_STORAGE_KEYS) {
    try {
      storage.removeItem(key);
    } catch {
      // Each legacy key is independent; continue cleanup when one removal fails.
    }
  }
}

function safeLocalStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
