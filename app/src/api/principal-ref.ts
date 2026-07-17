import {
  requireBoundedPublicStringSchemaContract
} from "./public-contract-source";

const PRINCIPAL_REF_CONTRACT =
  requireBoundedPublicStringSchemaContract("PrincipalRef");

declare const principalRefBrand: unique symbol;
export type PrincipalRef = string & {
  readonly [principalRefBrand]: true;
};

export function isPrincipalRef(value: unknown): value is PrincipalRef {
  return PRINCIPAL_REF_CONTRACT.matches(value);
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
