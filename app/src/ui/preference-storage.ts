export function readStoredPreference(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeStoredPreference(key: string, value: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // The live preference remains effective when browser storage is unavailable.
  }
}

export function subscribeStoredPreference(
  key: string,
  changed: () => void
): () => void {
  if (typeof window === "undefined") return () => undefined;
  const receiveStorageChange = (event: StorageEvent) => {
    if (event.key !== key && event.key !== null) return;
    try {
      if (event.storageArea !== window.localStorage) return;
    } catch {
      return;
    }
    changed();
  };
  window.addEventListener("storage", receiveStorageChange);
  return () => window.removeEventListener("storage", receiveStorageChange);
}
