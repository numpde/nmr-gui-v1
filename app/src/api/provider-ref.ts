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
