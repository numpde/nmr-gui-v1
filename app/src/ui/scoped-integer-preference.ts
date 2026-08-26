import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState
} from "react";

import type { PrincipalRef } from "../api/principal-ref";

const PERSISTENCE_DELAY_MS = 150;

export type ScopedPreferenceScope = Readonly<{
  apiOrigin: string;
  principalRef: PrincipalRef;
}>;

export type ScopedIntegerPreferenceDefinition = Readonly<{
  storagePrefix: string;
  defaultValue: number;
  normalize: (value: number) => number;
  parse: (value: string | null) => number;
}>;

type PreferenceState = Readonly<{
  storageKey: string | null;
  value: number;
}>;

type PendingWrite = Readonly<{
  storageKey: string;
  value: number;
}>;

export function useScopedIntegerPreference(
  scope: ScopedPreferenceScope | null,
  definition: ScopedIntegerPreferenceDefinition
): readonly [number, (value: number) => void, (value?: number) => void] {
  const storageKey = scope === null
    ? null
    : definition.storagePrefix + scopedPreferenceScopeKey(scope);
  const [preference, setPreference] = useState<PreferenceState>(() => ({
    storageKey,
    value: readPreference(storageKey, definition)
  }));
  const current = preference.storageKey === storageKey
    ? preference
    : {
        storageKey,
        value: readPreference(storageKey, definition)
      };
  const currentRef = useRef(current);
  const pendingWrite = useRef<PendingWrite | null>(null);
  const persistenceTimer = useRef<number | null>(null);

  useLayoutEffect(() => {
    currentRef.current = current;
  }, [current]);

  useLayoutEffect(() => () => {
    flushPendingWriteForKey(
      storageKey,
      pendingWrite,
      persistenceTimer
    );
  }, [storageKey]);

  const flush = useCallback(() => {
    if (persistenceTimer.current !== null) {
      window.clearTimeout(persistenceTimer.current);
      persistenceTimer.current = null;
    }
    const pending = pendingWrite.current;
    pendingWrite.current = null;
    if (pending !== null) writePreference(pending);
  }, []);

  const setValue = useCallback((requestedValue: number) => {
    const value = definition.normalize(requestedValue);
    if (
      currentRef.current.storageKey === storageKey &&
      currentRef.current.value === value
    ) return;
    const next = { storageKey, value };
    currentRef.current = next;
    setPreference(next);
    if (storageKey === null || typeof window === "undefined") return;
    pendingWrite.current = { storageKey, value };
    if (persistenceTimer.current !== null) {
      window.clearTimeout(persistenceTimer.current);
    }
    persistenceTimer.current = window.setTimeout(
      flush,
      PERSISTENCE_DELAY_MS
    );
  }, [definition, flush, storageKey]);

  const commit = useCallback((requestedValue?: number) => {
    if (requestedValue === undefined) {
      flush();
      return;
    }
    const value = definition.normalize(requestedValue);
    cancelPendingWrite(storageKey, pendingWrite, persistenceTimer);
    if (storageKey !== null) writePreference({ storageKey, value });
  }, [definition, flush, storageKey]);

  useEffect(() => {
    setPreference((stored) => stored.storageKey === storageKey
      ? stored
      : currentRef.current
    );
  }, [storageKey]);

  useEffect(() => {
    function receiveStoredPreference(event: StorageEvent): void {
      if (
        currentRef.current.storageKey !== storageKey ||
        !isPreferenceStorageEvent(event, storageKey)
      ) return;
      cancelPendingWrite(storageKey, pendingWrite, persistenceTimer);
      const value = event.key === null
        ? readPreference(storageKey, definition)
        : definition.parse(event.newValue);
      if (currentRef.current.value === value) return;
      const next = { storageKey, value };
      currentRef.current = next;
      setPreference(next);
    }
    window.addEventListener("storage", receiveStoredPreference);
    window.addEventListener("pagehide", flush);
    if (pendingWrite.current?.storageKey !== storageKey) {
      const value = readPreference(storageKey, definition);
      if (currentRef.current.value !== value) {
        const next = { storageKey, value };
        currentRef.current = next;
        setPreference(next);
      }
    }
    return () => {
      window.removeEventListener("storage", receiveStoredPreference);
      window.removeEventListener("pagehide", flush);
    };
  }, [definition, flush, storageKey]);

  return [current.value, setValue, commit] as const;
}

export function scopedPreferenceScopeKey(
  scope: ScopedPreferenceScope
): string {
  return JSON.stringify([scope.apiOrigin, scope.principalRef]);
}

function readPreference(
  storageKey: string | null,
  definition: ScopedIntegerPreferenceDefinition
): number {
  if (storageKey === null || typeof window === "undefined") {
    return definition.defaultValue;
  }
  try {
    return definition.parse(window.localStorage.getItem(storageKey));
  } catch {
    return definition.defaultValue;
  }
}

function writePreference(pending: PendingWrite): void {
  try {
    window.localStorage.setItem(pending.storageKey, String(pending.value));
  } catch {
    // The live preference remains effective when browser storage is unavailable.
  }
}

function flushPendingWriteForKey(
  storageKey: string | null,
  pendingWrite: { current: PendingWrite | null },
  persistenceTimer: { current: number | null }
): void {
  if (pendingWrite.current?.storageKey !== storageKey) return;
  if (persistenceTimer.current !== null) {
    window.clearTimeout(persistenceTimer.current);
    persistenceTimer.current = null;
  }
  const pending = pendingWrite.current;
  pendingWrite.current = null;
  writePreference(pending);
}

function cancelPendingWrite(
  storageKey: string | null,
  pendingWrite: { current: PendingWrite | null },
  persistenceTimer: { current: number | null }
): void {
  if (pendingWrite.current?.storageKey !== storageKey) return;
  pendingWrite.current = null;
  if (persistenceTimer.current === null) return;
  window.clearTimeout(persistenceTimer.current);
  persistenceTimer.current = null;
}

function isPreferenceStorageEvent(
  event: StorageEvent,
  storageKey: string | null
): boolean {
  if (storageKey === null) return false;
  try {
    return (event.key === storageKey || event.key === null) &&
      event.storageArea === window.localStorage;
  } catch {
    return false;
  }
}
