/** Admits the provider-owned result schema identifier published by OpenAPI. */
import {
  requireBoundedPublicStringExclusionContract
} from "./public-contract-source";

const CONTRACT = requireBoundedPublicStringExclusionContract("ResultSchemaId");

declare const resultSchemaIdBrand: unique symbol;
export type ResultSchemaId = string & {
  readonly [resultSchemaIdBrand]: true;
};

export function isResultSchemaId(value: unknown): value is ResultSchemaId {
  return CONTRACT.matches(value);
}
