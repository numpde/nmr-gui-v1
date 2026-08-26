import {
  type ScopedPreferenceScope,
  useScopedIntegerPreference
} from "./scoped-integer-preference";

const COLUMN_WIDTH_STORAGE_PREFIX = "v1b.workspace-column-width-rem:";

export const WORKSPACE_COLUMN_WIDTH_DEFAULT = 20;
export const WORKSPACE_COLUMN_WIDTH_MINIMUM = 16;
export const WORKSPACE_COLUMN_WIDTH_MAXIMUM = 36;

const columnWidthPreference = {
  storagePrefix: COLUMN_WIDTH_STORAGE_PREFIX,
  defaultValue: WORKSPACE_COLUMN_WIDTH_DEFAULT,
  normalize: normalizeWorkspaceColumnWidth,
  parse: parseWorkspaceColumnWidth
} as const;

export function useWorkspaceColumnWidth(
  scope: ScopedPreferenceScope
): readonly [number, (width: number) => void, (width?: number) => void] {
  return useScopedIntegerPreference(scope, columnWidthPreference);
}

export function normalizeWorkspaceColumnWidth(width: number): number {
  if (!Number.isFinite(width)) return WORKSPACE_COLUMN_WIDTH_DEFAULT;
  return Math.max(
    WORKSPACE_COLUMN_WIDTH_MINIMUM,
    Math.min(WORKSPACE_COLUMN_WIDTH_MAXIMUM, Math.round(width))
  );
}

function parseWorkspaceColumnWidth(value: string | null): number {
  if (value === null || !/^(0|[1-9]\d*)$/.test(value)) {
    return WORKSPACE_COLUMN_WIDTH_DEFAULT;
  }
  const width = Number(value);
  return width >= WORKSPACE_COLUMN_WIDTH_MINIMUM &&
      width <= WORKSPACE_COLUMN_WIDTH_MAXIMUM
    ? width
    : WORKSPACE_COLUMN_WIDTH_DEFAULT;
}
