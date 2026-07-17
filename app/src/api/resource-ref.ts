import { requirePublicStringSchemaContract } from "./public-contract-source";

const RESOURCE_REF_CONTRACT =
  requirePublicStringSchemaContract("ResourceRef");
declare const RESOURCE_REF_TYPE: unique symbol;

export type ResourceRef = string & {
  readonly [RESOURCE_REF_TYPE]: true;
};

export function isResourceRef(value: unknown): value is ResourceRef {
  return RESOURCE_REF_CONTRACT.matches(value);
}

export function requireResourceRef(label: string, value: unknown): ResourceRef {
  if (!isResourceRef(value)) {
    throw new Error(`${label} must be a ResourceRef.`);
  }
  return value;
}
