import { hasExactKeys, isRecord, parseUniqueArrayItems } from "../protocol/object-shape";
import { tryParseJsonWithUniqueObjectNames } from "../protocol/strict-json";

import {
  JOB_PROVIDER_SELECTION_MAX_ITEMS,
  JOB_PROVIDER_SELECTION_RESPONSE_KEYS,
  JOB_PROVIDER_SELECTION_RESPONSE_SCHEMA_ID
} from "./contract";
import { isProviderRef, type ProviderRef } from "./provider-ref";

export function parseJobProviderSelectionResponse(
  bodyText: string
): readonly ProviderRef[] | undefined {
  const parsed = tryParseJsonWithUniqueObjectNames(bodyText);
  if (!parsed.ok || !isSelectionEnvelope(parsed.value)) return undefined;
  const providerRefs = parseUniqueArrayItems(
    parsed.value.provider_refs,
    (value) => isProviderRef(value) ? value : undefined,
    (providerRef) => providerRef
  );
  return providerRefs === undefined ? undefined : Object.freeze(providerRefs);
}

function isSelectionEnvelope(
  value: unknown
): value is Record<string, unknown> & { provider_refs: unknown[] } {
  return isRecord(value) &&
    hasExactKeys(value, JOB_PROVIDER_SELECTION_RESPONSE_KEYS) &&
    value.schema_id === JOB_PROVIDER_SELECTION_RESPONSE_SCHEMA_ID &&
    Array.isArray(value.provider_refs) &&
    value.provider_refs.length <= JOB_PROVIDER_SELECTION_MAX_ITEMS;
}
