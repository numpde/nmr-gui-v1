import { parseUniqueArrayItems } from "../protocol/object-shape";
import { tryParseJsonWithUniqueObjectNames } from "../protocol/strict-json";
import { schema as selectionSchema } from "../generated/nmr-api/schema-JobProviderSelection";
import { schema as responseSchema } from "../generated/nmr-api/schema-JobProviderSelectionResponseV1";
import { isProviderRef, type ProviderRef } from "./provider-ref";

export const JOB_PROVIDER_SELECTION_MAX_ITEMS = selectionSchema.maxItems;
export const JOB_PROVIDER_SELECTION_RESPONSE_SCHEMA_ID = responseSchema.schemaId;

export function canonicalJobProviderSelection(
  values: readonly unknown[]
): readonly ProviderRef[] {
  if (values.length > JOB_PROVIDER_SELECTION_MAX_ITEMS) {
    throw new Error("Job-provider selection exceeds the API contract limit.");
  }
  const refs: ProviderRef[] = [];
  const seen = new Set<ProviderRef>();
  for (const value of values) {
    if (!isProviderRef(value) || seen.has(value)) {
      throw new Error("Job-provider selection must contain unique valid provider refs.");
    }
    seen.add(value);
    refs.push(value);
  }
  return Object.freeze(refs.sort());
}

/** Returns a canonical provider set, or undefined for any malformed response. */
export function parseJobProviderSelectionResponse(
  bodyText: string,
  validate: (value: unknown) => value is { provider_refs: readonly unknown[] }
): readonly ProviderRef[] | undefined {
  const parsed = tryParseJsonWithUniqueObjectNames(bodyText);
  if (!parsed.ok || !validate(parsed.value)) return undefined;
  const providerRefs = parseUniqueArrayItems(
    parsed.value.provider_refs,
    (value) => isProviderRef(value) ? value : undefined,
    (providerRef) => providerRef
  );
  // Array position has no preference meaning; the contract projection is the
  // single owner of the provider set's canonical order.
  return providerRefs === undefined
    ? undefined
    : canonicalJobProviderSelection(providerRefs);
}
