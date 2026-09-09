import apiContract from "../../../api-contract/nmr_api_public.v1.json";

import type { NmrSignedRequestMethod } from "../protocol/nmr-signed-request-method";
import { hasExactKeys, isRecord } from "../protocol/object-shape";

export type PublicApiContract = {
  openapi: "3.1.1";
  components?: Record<string, unknown>;
  paths?: Record<string, unknown>;
  security?: readonly unknown[];
};

export type PublicApiOperation = {
  security?: unknown;
  parameters?: unknown;
  responses?: unknown;
  requestBody?: unknown;
  "x-nmr-route-name"?: unknown;
  "x-nmr-authorization-actions"?: unknown;
  "x-nmr-request-schema-id"?: unknown;
  "x-nmr-specification-schema-id"?: unknown;
  "x-nmr-response-schema-id"?: unknown;
  "x-nmr-requires-content-digest"?: unknown;
  "x-nmr-max-request-body-bytes"?: unknown;
  "x-nmr-max-query-bytes"?: unknown;
  "x-nmr-max-response-bytes"?: unknown;
  "x-nmr-outcome-certainty"?: unknown;
};

export type PublicApiMethod = Lowercase<NmrSignedRequestMethod>;

export type PublicContractSource = Readonly<{
  security: unknown;
  getPathItem: (path: string) => Record<string, unknown> | undefined;
  getOperation: (
    path: string,
    method: PublicApiMethod
  ) => PublicApiOperation | undefined;
  getHeader: (name: string) => Record<string, unknown> | undefined;
  getParameter: (name: string) => Record<string, unknown> | undefined;
  getSchema: (name: string) => Record<string, unknown> | undefined;
  getSecurityScheme: (name: string) => Record<string, unknown> | undefined;
}>;

declare const publicComponentSchemaIdBrand: unique symbol;
export type PublicComponentSchemaId<Name extends string> = string & {
  readonly [publicComponentSchemaIdBrand]: Name;
};

export type PublicStringShape = Readonly<{
  minLength?: number;
  maxLength?: number;
  format?: string;
}>;

export type PublicStringSchemaContract = Readonly<PublicStringShape & {
  pattern: string;
  matches: (value: unknown) => value is string;
}>;

export type PublicStringExclusionContract = Readonly<PublicStringShape & {
  excludedPattern: string;
  excludes: (value: unknown) => boolean;
  matches: (value: unknown) => value is string;
}>;

const PUBLIC_API_CONTRACT = readPublicApiContract(
  freezeJsonTree(structuredClone(apiContract))
);
export const PUBLIC_CONTRACT_SOURCE =
  createPublicContractSource(PUBLIC_API_CONTRACT);

/** Clone the checked-in snapshot for isolated admission and drift proofs. */
export function clonePublicApiContractSnapshot(): Record<string, unknown> {
  return structuredClone(PUBLIC_API_CONTRACT) as Record<string, unknown>;
}

/** Admit one immutable snapshot of a public OpenAPI document. */
export function createPublicContractSource(
  value: unknown
): PublicContractSource {
  const contract = readPublicApiContract(freezeJsonTree(structuredClone(value)));
  return Object.freeze({
    security: contract.security,
    getPathItem: (path: string) => getPublicPathItem(contract, path),
    getOperation: (path: string, method: PublicApiMethod) => {
      const operation = getPublicPathItem(contract, path)?.[method];
      return isRecord(operation) ? operation as PublicApiOperation : undefined;
    },
    getHeader: (name: string) => getPublicComponent(contract, "headers", name),
    getParameter: (name: string) =>
      getPublicComponent(contract, "parameters", name),
    getSchema: (name: string) =>
      getPublicComponent(contract, "schemas", name),
    getSecurityScheme: (name: string) =>
      getPublicComponent(contract, "securitySchemes", name)
  });
}

export function requirePublicApiOperation(
  path: string,
  method: PublicApiMethod
): PublicApiOperation {
  const operation = PUBLIC_CONTRACT_SOURCE.getOperation(path, method);
  if (operation === undefined) {
    throw new Error(
      `Public API contract does not expose ${method.toUpperCase()} ${path}.`
    );
  }
  return operation;
}

const PUBLIC_SCHEMA_PROSE_KEYS = new Set([
  "$comment",
  "description",
  "title"
]);

/** Admit a schema reference plus inert prose that cannot narrow its values. */
export function isPublicSchemaReferenceTo(
  value: unknown,
  schemaName: string
): boolean {
  return (
    isRecord(value) &&
    value.$ref === `#/components/schemas/${schemaName}` &&
    Object.entries(value).every(
      ([name, candidate]) =>
        name === "$ref" ||
        (PUBLIC_SCHEMA_PROSE_KEYS.has(name) &&
          typeof candidate === "string")
    )
  );
}

/** Check the JSON projection without claiming policy over other media types. */
export function hasJsonContentSchemaReferenceTo(
  value: unknown,
  schemaName: string
): boolean {
  if (!isRecord(value) || !isRecord(value.content)) return false;
  const jsonContent = value.content["application/json"];
  return isRecord(jsonContent) &&
    isPublicSchemaReferenceTo(jsonContent.schema, schemaName);
}

export function readPublicOperationAuthorizationActions(
  operation: PublicApiOperation,
  description: string
): readonly string[] {
  const actions = operation["x-nmr-authorization-actions"];
  if (
    !Array.isArray(actions) ||
    actions.length === 0 ||
    !actions.every((action) => typeof action === "string" && action.length > 0) ||
    new Set(actions).size !== actions.length
  ) {
    throw new Error(`${description} must publish authorization actions.`);
  }
  return Object.freeze([...actions]);
}

function getPublicPathItem(
  contract: PublicApiContract,
  path: string
): Record<string, unknown> | undefined {
  const pathItem = contract.paths?.[path];
  return isRecord(pathItem) ? pathItem : undefined;
}

function getPublicComponent(
  contract: PublicApiContract,
  group: "headers" | "parameters" | "schemas" | "securitySchemes",
  name: string
): Record<string, unknown> | undefined {
  const componentGroup = contract.components?.[group];
  if (!isRecord(componentGroup)) return undefined;
  const component = componentGroup[name];
  return isRecord(component) ? component : undefined;
}

export function requirePublicComponentSchemaId<Name extends string>(
  name: Name
): PublicComponentSchemaId<Name> {
  const schemaId = PUBLIC_CONTRACT_SOURCE.getSchema(name)?.["x-nmr-schema-id"];
  if (typeof schemaId !== "string" || schemaId.length === 0) {
    throw new Error(`Public API contract ${name} must publish its schema ID.`);
  }
  return schemaId as PublicComponentSchemaId<Name>;
}

export function requirePublicStringSchemaContract(
  name: string
): PublicStringSchemaContract {
  return readPublicStringSchemaContract(
    PUBLIC_CONTRACT_SOURCE.getSchema(name),
    `API contract ${name}`
  );
}

export function readPublicStringSchemaContract(
  schema: unknown,
  description: string
): PublicStringSchemaContract {
  const shape = readPublicStringShape(schema, description);
  if (
    !isRecord(schema) ||
    typeof schema.pattern !== "string" ||
    hasUnsupportedStringAssertions(schema, ["pattern"])
  ) {
    throw new Error(`${description} must publish a valid string schema.`);
  }
  const regexp = compilePublicPattern(schema.pattern, description);
  return Object.freeze({
    pattern: schema.pattern,
    ...shape,
    matches: (value: unknown): value is string =>
      matchesPublicStringShape(value, shape) && regexp.test(value)
  });
}

export function requirePublicStringExclusionContract(
  name: string
): PublicStringExclusionContract {
  return readPublicStringExclusionContract(
    PUBLIC_CONTRACT_SOURCE.getSchema(name),
    `API contract ${name}`
  );
}

export function requireBoundedPublicStringExclusionContract(
  name: string
): PublicStringExclusionContract & { minLength: number; maxLength: number } {
  return requireStringLengthBounds(
    `API contract ${name}`,
    requirePublicStringExclusionContract(name)
  );
}

export function readPublicStringExclusionContract(
  schema: unknown,
  description: string
): PublicStringExclusionContract {
  const shape = readPublicStringShape(schema, description);
  const exclusion = isRecord(schema) ? schema.not : undefined;
  if (
    !isRecord(exclusion) ||
    !hasExactKeys(exclusion, ["pattern"]) ||
    typeof exclusion.pattern !== "string" ||
    !isRecord(schema) ||
    hasUnsupportedStringAssertions(schema, ["not"])
  ) {
    throw new Error(
      `${description} must publish one valid excluded string pattern.`
    );
  }
  const regexp = compilePublicPattern(exclusion.pattern, description);
  const excludes = (value: unknown): boolean =>
    typeof value === "string" && regexp.test(value);
  return Object.freeze({
    excludedPattern: exclusion.pattern,
    excludes,
    ...shape,
    matches: (value: unknown): value is string =>
      matchesPublicStringShape(value, shape) && !excludes(value)
  });
}

export function requireBoundedPublicStringSchemaContract(
  name: string
): PublicStringSchemaContract & { minLength: number; maxLength: number } {
  return readBoundedPublicStringSchemaContract(
    PUBLIC_CONTRACT_SOURCE.getSchema(name),
    `API contract ${name}`
  );
}

export function readBoundedPublicStringSchemaContract(
  schema: unknown,
  description: string
): PublicStringSchemaContract & { minLength: number; maxLength: number } {
  return requireStringLengthBounds(
    description,
    readPublicStringSchemaContract(schema, description)
  );
}

function requireStringLengthBounds<Contract extends PublicStringShape>(
  description: string,
  contract: Contract
): Contract & { minLength: number; maxLength: number } {
  if (contract.minLength === undefined || contract.maxLength === undefined) {
    throw new Error(`${description} must publish string length bounds.`);
  }
  return Object.freeze({
    ...contract,
    minLength: contract.minLength,
    maxLength: contract.maxLength
  });
}

function readPublicApiContract(value: unknown): PublicApiContract {
  if (
    !isRecord(value) ||
    value.openapi !== "3.1.1" ||
    (value.paths !== undefined && !isRecord(value.paths)) ||
    (value.components !== undefined && !isRecord(value.components)) ||
    (value.security !== undefined && !Array.isArray(value.security))
  ) {
    throw new Error("Public API contract snapshot is malformed.");
  }
  if (isRecord(value.components)) {
    for (const group of [
      "headers",
      "parameters",
      "schemas",
      "securitySchemes"
    ] as const) {
      if (
        value.components[group] !== undefined &&
        !isRecord(value.components[group])
      ) {
        throw new Error("Public API contract snapshot is malformed.");
      }
    }
  }
  return value as PublicApiContract;
}

function freezeJsonTree(value: unknown): unknown {
  if (Array.isArray(value)) {
    for (const item of value) freezeJsonTree(item);
    return Object.freeze(value);
  }
  if (isRecord(value)) {
    for (const item of Object.values(value)) freezeJsonTree(item);
    return Object.freeze(value);
  }
  return value;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function readPublicStringShape(
  schema: unknown,
  description: string
): PublicStringShape {
  if (!isRecord(schema)) {
    throw new Error(`${description} must publish a valid string schema.`);
  }
  const minLength = schema.minLength;
  const maxLength = schema.maxLength;
  const format = schema.format;
  if (
    schema.type !== "string" ||
    (minLength !== undefined && !isNonNegativeInteger(minLength)) ||
    (maxLength !== undefined && !isNonNegativeInteger(maxLength)) ||
    (minLength !== undefined &&
      maxLength !== undefined &&
      minLength > maxLength) ||
    (format !== undefined && typeof format !== "string")
  ) {
    throw new Error(`${description} must publish a valid string schema.`);
  }
  return {
    ...(minLength === undefined ? {} : { minLength }),
    ...(maxLength === undefined ? {} : { maxLength }),
    ...(format === undefined ? {} : { format })
  };
}

function compilePublicPattern(pattern: string, description: string): RegExp {
  try {
    return new RegExp(pattern, "u");
  } catch {
    throw new Error(`${description} must publish a valid string pattern.`);
  }
}

export function matchesPublicStringShape(
  value: unknown,
  shape: PublicStringShape
): value is string {
  if (typeof value !== "string") return false;
  const length = [...value].length;
  return (
    (shape.minLength === undefined || length >= shape.minLength) &&
    (shape.maxLength === undefined || length <= shape.maxLength)
  );
}

const PUBLIC_STRING_ASSERTION_KEYS = [
  "$ref",
  "allOf",
  "anyOf",
  "const",
  "else",
  "enum",
  "if",
  "not",
  "oneOf",
  "pattern",
  "then"
] as const;

function hasUnsupportedStringAssertions(
  schema: Record<string, unknown>,
  supported: readonly string[]
): boolean {
  return PUBLIC_STRING_ASSERTION_KEYS.some(
    (name) => schema[name] !== undefined && !supported.includes(name)
  );
}
