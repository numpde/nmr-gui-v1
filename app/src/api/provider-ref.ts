import { requireBoundedPublicStringSchemaContract } from "./public-contract-source";

declare const PROVIDER_REF_TYPE: unique symbol;

const PROVIDER_REF_CONTRACT =
  requireBoundedPublicStringSchemaContract("ProviderRef");
export const PROVIDER_REF_MAX_LENGTH = PROVIDER_REF_CONTRACT.maxLength;
export const PROVIDER_REF_MIN_LENGTH = PROVIDER_REF_CONTRACT.minLength;
export const PROVIDER_REF_PATTERN = PROVIDER_REF_CONTRACT.pattern;

const PROVIDER_REF_RE = new RegExp(PROVIDER_REF_PATTERN);

export type ProviderRef = string & {
  readonly [PROVIDER_REF_TYPE]: true;
};

export function isProviderRef(value: unknown): value is ProviderRef {
  return (
    typeof value === "string" &&
    value.length >= PROVIDER_REF_MIN_LENGTH &&
    value.length <= PROVIDER_REF_MAX_LENGTH &&
    PROVIDER_REF_RE.test(value)
  );
}

export function requireProviderRef(name: string, value: unknown): ProviderRef {
  if (!isProviderRef(value)) {
    throw new Error(`${name} must match the API ProviderRef contract.`);
  }
  return value;
}
