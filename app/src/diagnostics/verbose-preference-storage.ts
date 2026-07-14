const VERBOSE_LOGGING_STORAGE_KEY = "nmr-gui-v1.auth.verbose-logging";

export function readVerboseLogging(storage = safeLocalStorage()): boolean {
  try {
    return storage?.getItem(VERBOSE_LOGGING_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

export function writeVerboseLogging(
  enabled: boolean,
  storage = safeLocalStorage()
): void {
  try {
    if (enabled) {
      storage?.setItem(VERBOSE_LOGGING_STORAGE_KEY, "true");
    } else {
      storage?.removeItem(VERBOSE_LOGGING_STORAGE_KEY);
    }
  } catch {
    // The preference is optional; diagnostics still work when storage is unavailable.
  }
}

function safeLocalStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
