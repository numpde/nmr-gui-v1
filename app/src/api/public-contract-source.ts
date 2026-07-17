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

export type PublicStringSchemaContract = Readonly<{
  pattern: string;
  minLength?: number;
  maxLength?: number;
  format?: string;
}>;

export const PUBLIC_API_CONTRACT = readPublicApiContract(apiContract);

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
  try {
    new RegExp(schema.pattern);
  } catch {
    throw new Error(`API contract ${name} must publish a valid string pattern.`);
  }
  return Object.freeze({
    pattern: schema.pattern,
    ...(minLength === undefined ? {} : { minLength }),
    ...(maxLength === undefined ? {} : { maxLength }),
    ...(format === undefined ? {} : { format })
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
