import { validateProviderRef } from "../generated/nmr-api/validator-validateProviderRef.js";

declare const PROVIDER_REF_TYPE: unique symbol;

export type ProviderRef = string & {
  readonly [PROVIDER_REF_TYPE]: true;
};

export function isProviderRef(value: unknown): value is ProviderRef {
  return validateProviderRef(value);
}
