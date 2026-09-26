/** Admits the provider-owned result schema identifier published by OpenAPI. */
import { validateResultSchemaId } from "../generated/nmr-api/validator-validateResultSchemaId.js";

declare const resultSchemaIdBrand: unique symbol;
export type ResultSchemaId = string & {
  readonly [resultSchemaIdBrand]: true;
};

export function isResultSchemaId(value: unknown): value is ResultSchemaId {
  return validateResultSchemaId(value);
}
