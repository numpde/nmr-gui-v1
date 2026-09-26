import { validateOperationRef } from "../generated/nmr-api/validator-validateOperationRef.js";

declare const operationRefBrand: unique symbol;
export type OperationRef = string & {
  readonly [operationRefBrand]: true;
};

export function isOperationRef(value: unknown): value is OperationRef {
  return validateOperationRef(value);
}

export function requireOperationRef(
  description: string,
  value: unknown
): OperationRef {
  if (!isOperationRef(value)) {
    throw new Error(`${description} must match the API OperationRef contract.`);
  }
  return value;
}
