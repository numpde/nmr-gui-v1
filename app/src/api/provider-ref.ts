import { requireBoundedPublicStringSchemaContract } from "./public-contract-source";

declare const PROVIDER_REF_TYPE: unique symbol;

const PROVIDER_REF_CONTRACT =
  requireBoundedPublicStringSchemaContract("ProviderRef");

export type ProviderRef = string & {
  readonly [PROVIDER_REF_TYPE]: true;
};

export function isProviderRef(value: unknown): value is ProviderRef {
  return PROVIDER_REF_CONTRACT.matches(value);
}

export function requireProviderRef(name: string, value: unknown): ProviderRef {
  if (!isProviderRef(value)) {
    throw new Error(`${name} must match the API ProviderRef contract.`);
  }
  return value;
}
