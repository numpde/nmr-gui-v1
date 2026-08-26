import {
  IDENTITY_COLOR_KEY_DEFAULT,
  IDENTITY_COLOR_KEY_PERIOD,
  normalizeIdentityColorKey
} from "./identity-color";
import {
  type ScopedPreferenceScope,
  useScopedIntegerPreference
} from "./scoped-integer-preference";

const IDENTITY_COLOR_KEY_STORAGE_PREFIX = "v1b.identity-color-key:";

const identityColorPreference = {
  storagePrefix: IDENTITY_COLOR_KEY_STORAGE_PREFIX,
  defaultValue: IDENTITY_COLOR_KEY_DEFAULT,
  normalize: normalizeIdentityColorKey,
  parse: parseIdentityColorKey
} as const;

export type IdentityColorPreferenceScope = ScopedPreferenceScope;

export function useIdentityColorKey(
  scope: IdentityColorPreferenceScope | null
): readonly [number, (key: number) => void] {
  const [key, setKey] = useScopedIntegerPreference(
    scope,
    identityColorPreference
  );
  return [key, setKey] as const;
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
