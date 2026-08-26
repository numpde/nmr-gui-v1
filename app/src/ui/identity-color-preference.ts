import { useCallback, useEffect, useState } from "react";

import type { PrincipalRef } from "../api/principal-ref";
import {
  IDENTITY_COLOR_KEY_DEFAULT,
  IDENTITY_COLOR_KEY_PERIOD,
  normalizeIdentityColorKey
} from "./identity-color";

const IDENTITY_COLOR_KEY_STORAGE_PREFIX = "v1b.identity-color-key:";

type IdentityColorPreference = Readonly<{
  storageKey: string | null;
  key: number;
}>;

export type IdentityColorPreferenceScope = Readonly<{
  apiOrigin: string;
  principalRef: PrincipalRef;
}>;

export function useIdentityColorKey(
  scope: IdentityColorPreferenceScope | null
): readonly [number, (key: number) => void] {
  const storageKey = scope === null ? null : identityColorKeyStorageKey(scope);
  const [preference, setPreference] = useState<IdentityColorPreference>(() => ({
    storageKey,
    key: readIdentityColorKey(storageKey)
  }));
  // A scope change must never render the previous principal's color key.
  const keyForCurrentScope = preference.storageKey === storageKey
    ? preference.key
    : readIdentityColorKey(storageKey);
  const setKey = useCallback((nextKey: number) => {
    const normalized = normalizeIdentityColorKey(nextKey);
    setPreference({ storageKey, key: normalized });
    writeIdentityColorKey(storageKey, normalized);
  }, [storageKey]);

  useEffect(() => {
    setPreference((current) => current.storageKey === storageKey
      ? current
      : { storageKey, key: readIdentityColorKey(storageKey) }
    );
  }, [storageKey]);

  useEffect(() => {
    function receiveStoredKey(event: StorageEvent): void {
      if (!isIdentityColorStorageEvent(event, storageKey)) return;
      setPreference({
        storageKey,
        key: parseIdentityColorKey(event.newValue)
      });
    }
    window.addEventListener("storage", receiveStoredKey);
    return () => window.removeEventListener("storage", receiveStoredKey);
  }, [storageKey]);

  return [keyForCurrentScope, setKey] as const;
}

function identityColorKeyStorageKey(
  scope: IdentityColorPreferenceScope
): string {
  return IDENTITY_COLOR_KEY_STORAGE_PREFIX + JSON.stringify([
    scope.apiOrigin,
    scope.principalRef
  ]);
}

function readIdentityColorKey(storageKey: string | null): number {
  if (storageKey === null) return IDENTITY_COLOR_KEY_DEFAULT;
  try {
    return typeof window === "undefined"
      ? IDENTITY_COLOR_KEY_DEFAULT
      : parseIdentityColorKey(
          window.localStorage.getItem(storageKey)
        );
  } catch {
    return IDENTITY_COLOR_KEY_DEFAULT;
  }
}

function writeIdentityColorKey(
  storageKey: string | null,
  key: number
): void {
  if (storageKey === null) return;
  try {
    window.localStorage.setItem(
      storageKey,
      String(key)
    );
  } catch {
    // The live preference remains effective when browser storage is unavailable.
  }
}

function parseIdentityColorKey(value: string | null): number {
  if (value === null || !/^(0|[1-9]\d*)$/.test(value)) {
    return IDENTITY_COLOR_KEY_DEFAULT;
  }
  const parsed = Number(value);
  return parsed < IDENTITY_COLOR_KEY_PERIOD
    ? parsed
    : IDENTITY_COLOR_KEY_DEFAULT;
}

function isIdentityColorStorageEvent(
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
