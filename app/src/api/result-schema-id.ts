/** Admits the provider-owned result schema identifier published by OpenAPI. */
import {
  requireBoundedPublicStringExclusionContract
} from "./public-contract-source";

const CONTRACT = requireBoundedPublicStringExclusionContract("ResultSchemaId");

export type ResultSchemaId = string;

export function isResultSchemaId(value: unknown): value is ResultSchemaId {
  return CONTRACT.matches(value);
}
