import {
  type ScopedPreferenceScope,
  useScopedIntegerPreference
} from "./scoped-integer-preference";

const STORAGE_PREFIX = "v1b.workspace-column-navigation:";
const ENABLED = 1;
const DISABLED = 0;

const workspaceColumnNavigationPreference = {
  storagePrefix: STORAGE_PREFIX,
  defaultValue: ENABLED,
  normalize: normalizePreference,
  parse: parsePreference
} as const;

export function useWorkspaceColumnNavigationPreference(
  scope: ScopedPreferenceScope | null
): readonly [boolean, () => void] {
  const [stored, setStored, commitStored] = useScopedIntegerPreference(
    scope,
    workspaceColumnNavigationPreference
  );
  const enabled = stored === ENABLED;
  const toggle = () => {
    const next = enabled ? DISABLED : ENABLED;
    setStored(next);
    commitStored(next);
  };
  return [enabled, toggle] as const;
}

function normalizePreference(value: number): number {
  return value === DISABLED ? DISABLED : ENABLED;
}

function parsePreference(value: string | null): number {
  return value === String(DISABLED) ? DISABLED : ENABLED;
}
