import {
  requireBoundedPublicStringSchemaContract
} from "./public-contract-source";

const OPERATION_REF_CONTRACT =
  requireBoundedPublicStringSchemaContract("OperationRef");

declare const operationRefBrand: unique symbol;
export type OperationRef = string & {
  readonly [operationRefBrand]: true;
};

export function isOperationRef(value: unknown): value is OperationRef {
  return OPERATION_REF_CONTRACT.matches(value);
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
