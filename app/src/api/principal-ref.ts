import { validatePrincipalRef } from "../generated/nmr-api/validator-validatePrincipalRef.js";

declare const principalRefBrand: unique symbol;
export type PrincipalRef = string & {
  readonly [principalRefBrand]: true;
};

export function isPrincipalRef(value: unknown): value is PrincipalRef {
  return validatePrincipalRef(value);
}

export function requirePrincipalRef(
  description: string,
  value: unknown
): PrincipalRef {
  if (!isPrincipalRef(value)) {
    throw new Error(`${description} must match the API PrincipalRef contract.`);
  }
  return value;
}
