import apiContract from "../../../api-contract/nmr_api_public.v1.json";

import { isRecord } from "../protocol/object-shape";

export type PublicApiContract = {
  components?: unknown;
  paths: Record<string, unknown>;
  security?: unknown;
};

export type PublicApiOperation = {
  security?: unknown;
  parameters?: unknown;
  responses?: unknown;
  requestBody?: unknown;
  "x-nmr-route-name"?: unknown;
  "x-nmr-action"?: unknown;
  "x-nmr-request-schema-id"?: unknown;
  "x-nmr-specification-schema-id"?: unknown;
  "x-nmr-response-schema-id"?: unknown;
  "x-nmr-requires-content-digest"?: unknown;
  "x-nmr-max-body-bytes"?: unknown;
  "x-nmr-max-specification-depth"?: unknown;
  "x-nmr-max-query-bytes"?: unknown;
  "x-nmr-max-response-bytes"?: unknown;
  "x-nmr-outcome-certainty"?: unknown;
};

export type PublicApiMethod = "get" | "post" | "put";

declare const publicComponentSchemaIdBrand: unique symbol;
export type PublicComponentSchemaId<Name extends string> = string & {
  readonly [publicComponentSchemaIdBrand]: Name;
};

export type PublicStringSchemaContract = Readonly<{
  pattern: string;
  minLength?: number;
  maxLength?: number;
  format?: string;
  matches: (value: unknown) => value is string;
}>;

export const PUBLIC_API_CONTRACT = readPublicApiContract(apiContract);

export function requirePublicApiOperation(
  path: string,
  method: PublicApiMethod
): PublicApiOperation {
  const pathItem = PUBLIC_API_CONTRACT.paths[path];
  if (!isRecord(pathItem) || !isRecord(pathItem[method])) {
    throw new Error(
      `Public API contract does not expose ${method.toUpperCase()} ${path}.`
    );
  }
  return pathItem[method] as PublicApiOperation;
}

export function requirePublicOperationAction(
  path: string,
  method: PublicApiMethod
): string {
  const action = requirePublicApiOperation(path, method)["x-nmr-action"];
  if (typeof action !== "string" || action.length === 0) {
    throw new Error(
      `Public API contract ${method.toUpperCase()} ${path} must publish its action.`
    );
  }
  return action;
}

export function getPublicComponentSchema(
  name: string
): Record<string, unknown> | undefined {
  const components = PUBLIC_API_CONTRACT.components;
  if (!isRecord(components) || !isRecord(components.schemas)) {
    return undefined;
  }
  const schema = components.schemas[name];
  return isRecord(schema) ? schema : undefined;
}

export function getPublicComponentResponse(
  name: string
): Record<string, unknown> | undefined {
  const components = PUBLIC_API_CONTRACT.components;
  if (!isRecord(components) || !isRecord(components.responses)) {
    return undefined;
  }
  const response = components.responses[name];
  return isRecord(response) ? response : undefined;
}

export function requirePublicComponentSchemaId<Name extends string>(
  name: Name
): PublicComponentSchemaId<Name> {
  const schemaId = getPublicComponentSchema(name)?.["x-nmr-schema-id"];
  if (typeof schemaId !== "string" || schemaId.length === 0) {
    throw new Error(`Public API contract ${name} must publish its schema ID.`);
  }
  return schemaId as PublicComponentSchemaId<Name>;
}

export function requirePublicStringPropertyPattern(
  schemaName: string,
  propertyName: string
): string {
  const schema = getPublicComponentSchema(schemaName);
  const properties = schema?.properties;
  const property = isRecord(properties) ? properties[propertyName] : undefined;
  if (
    !isRecord(property) ||
    property.type !== "string" ||
    typeof property.pattern !== "string"
  ) {
    throw new Error(
      `Public API contract ${schemaName}.${propertyName} must publish a string pattern.`
    );
  }
  try {
    new RegExp(property.pattern);
  } catch {
    throw new Error(
      `Public API contract ${schemaName}.${propertyName} must publish a valid string pattern.`
    );
  }
  return property.pattern;
}

export function requirePublicStringSchemaContract(
  name: string
): PublicStringSchemaContract {
  const schema = getPublicComponentSchema(name);
  const minLength = schema?.minLength;
  const maxLength = schema?.maxLength;
  const format = schema?.format;
  if (
    schema?.type !== "string" ||
    typeof schema.pattern !== "string" ||
    (minLength !== undefined && !isNonNegativeInteger(minLength)) ||
    (maxLength !== undefined && !isNonNegativeInteger(maxLength)) ||
    (minLength !== undefined &&
      maxLength !== undefined &&
      minLength > maxLength) ||
    (format !== undefined && typeof format !== "string")
  ) {
    throw new Error(`API contract ${name} must publish a valid string schema.`);
  }
  let regexp: RegExp;
  try {
    regexp = new RegExp(schema.pattern);
  } catch {
    throw new Error(`API contract ${name} must publish a valid string pattern.`);
  }
  return Object.freeze({
    pattern: schema.pattern,
    ...(minLength === undefined ? {} : { minLength }),
    ...(maxLength === undefined ? {} : { maxLength }),
    ...(format === undefined ? {} : { format }),
    matches: (value: unknown): value is string => {
      if (typeof value !== "string") return false;
      const length = [...value].length;
      return (
        (minLength === undefined || length >= minLength) &&
        (maxLength === undefined || length <= maxLength) &&
        regexp.test(value)
      );
    }
  });
}

export function requireBoundedPublicStringSchemaContract(
  name: string
): PublicStringSchemaContract & { minLength: number; maxLength: number } {
  const schema = requirePublicStringSchemaContract(name);
  if (schema.minLength === undefined || schema.maxLength === undefined) {
    throw new Error(`API contract ${name} must publish string length bounds.`);
  }
  return Object.freeze({
    ...schema,
    minLength: schema.minLength,
    maxLength: schema.maxLength
  });
}

function readPublicApiContract(value: unknown): PublicApiContract {
  if (!isRecord(value) || !isRecord(value.paths)) {
    throw new Error("Public API contract snapshot is malformed.");
  }
  return value as PublicApiContract;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}
