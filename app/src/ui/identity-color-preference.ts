import { useCallback, useEffect, useState } from "react";

import type { PrincipalRef } from "../api/principal-ref";
import {
  IDENTITY_COLOR_KEY_DEFAULT,
  IDENTITY_COLOR_KEY_PERIOD,
  normalizeIdentityColorKey
} from "./identity-color";

const IDENTITY_COLOR_KEY_STORAGE_PREFIX = "v1b.identity-color-key:";

type ScopedIdentityColorKey = Readonly<{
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
  const [published, setPublished] = useState<ScopedIdentityColorKey>(() => ({
    storageKey,
    key: readIdentityColorKey(storageKey)
  }));
  const key = published.storageKey === storageKey
    ? published.key
    : readIdentityColorKey(storageKey);
  const setKey = useCallback((nextKey: number) => {
    const normalized = normalizeIdentityColorKey(nextKey);
    setPublished({ storageKey, key: normalized });
    writeIdentityColorKey(storageKey, normalized);
  }, [storageKey]);

  useEffect(() => {
    setPublished((current) => current.storageKey === storageKey
      ? current
      : { storageKey, key: readIdentityColorKey(storageKey) }
    );
  }, [storageKey]);

  useEffect(() => {
    function receiveStoredKey(event: StorageEvent): void {
      if (!isIdentityColorStorageEvent(event, storageKey)) return;
      setPublished({
        storageKey,
        key: parseIdentityColorKey(event.newValue)
      });
    }
    window.addEventListener("storage", receiveStoredKey);
    return () => window.removeEventListener("storage", receiveStoredKey);
  }, [storageKey]);

  return [key, setKey] as const;
}

export function identityColorKeyStorageKey(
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
