import projectOwnerSigningSchema from "../../../api-contract/project_owner_private_signing.v1.schema.json";
import { CANONICAL_BASE64_PATTERN } from "../protocol/canonical-base64";
import { hasExactKeys, isRecord } from "../protocol/object-shape";

const SUPPORTED_SCHEMA_ID = "nmr.authority_bootstrap.client_signing.v1";
const SUPPORTED_ALGORITHM = "ed25519";
const SUPPORTED_SCHEMA_DIALECT =
  "https://json-schema.org/draft/2020-12/schema";
const DOCUMENT_FIELDS = [
  "schema_id",
  "principal_ref",
  "credential_ref",
  "algorithm",
  "public_key_spki_der_b64",
  "private_key_pkcs8_pem"
] as const;

type ProjectOwnerSigningContract = Readonly<{
  algorithm: string;
  credentialRef: CredentialRefContract;
  documentKeys: readonly string[];
  schemaId: string;
}>;

type CredentialRefContract = Readonly<{
  maxLength: number;
  pattern: string;
  matches: (value: unknown) => value is CredentialRef;
}>;

declare const CREDENTIAL_REF_TYPE: unique symbol;

export type CredentialRef = string & {
  readonly [CREDENTIAL_REF_TYPE]: true;
};

export const PROJECT_OWNER_SIGNING_CONTRACT =
  readProjectOwnerSigningContract(projectOwnerSigningSchema);

export function readProjectOwnerSigningContract(
  value: unknown
): ProjectOwnerSigningContract {
  if (
    !isRecord(value) ||
    value.$schema !== SUPPORTED_SCHEMA_DIALECT ||
    value.type !== "object" ||
    !Array.isArray(value.required) ||
    !isRecord(value.properties)
  ) {
    throw incompatibleContract();
  }
  const requiredKeys = uniqueStrings(value.required);
  if (
    requiredKeys === undefined ||
    !DOCUMENT_FIELDS.every((field) => requiredKeys.includes(field))
  ) {
    throw incompatibleContract();
  }
  const schemaId = stringConst(value.properties.schema_id);
  const algorithm = stringConst(value.properties.algorithm);
  if (
    schemaId === undefined ||
    value.$id !== schemaId ||
    schemaId !== SUPPORTED_SCHEMA_ID ||
    algorithm === undefined ||
    algorithm !== SUPPORTED_ALGORITHM
  ) {
    throw incompatibleContract();
  }
  const credentialRef = readCredentialRefContract(
    value.properties.credential_ref
  );
  if (
    credentialRef === undefined ||
    !hasPlainStringSchema(value.properties.principal_ref) ||
    !hasNonEmptyStringSchema(value.properties.private_key_pkcs8_pem) ||
    !hasCanonicalBase64Schema(value.properties.public_key_spki_der_b64)
  ) {
    throw incompatibleContract();
  }
  return Object.freeze({
    algorithm,
    credentialRef,
    documentKeys: Object.freeze([...DOCUMENT_FIELDS]),
    schemaId
  });
}

export function isCredentialRef(value: unknown): value is CredentialRef {
  return PROJECT_OWNER_SIGNING_CONTRACT.credentialRef.matches(value);
}

export function requireCredentialRef(
  description: string,
  value: unknown
): CredentialRef {
  if (!isCredentialRef(value)) {
    throw new Error(
      `${description} must match the project-owner signing credential schema.`
    );
  }
  return value;
}

function readCredentialRefContract(
  value: unknown
): CredentialRefContract | undefined {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ["maxLength", "pattern", "type"]) ||
    value.type !== "string" ||
    !Number.isSafeInteger(value.maxLength) ||
    (value.maxLength as number) < 1 ||
    typeof value.pattern !== "string"
  ) {
    return undefined;
  }
  let regexp: RegExp;
  try {
    regexp = new RegExp(value.pattern, "u");
  } catch {
    return undefined;
  }
  const maxLength = value.maxLength as number;
  return Object.freeze({
    maxLength,
    pattern: value.pattern,
    matches: (candidate: unknown): candidate is CredentialRef =>
      typeof candidate === "string" &&
      [...candidate].length <= maxLength &&
      regexp.test(candidate)
  });
}

function stringConst(value: unknown): string | undefined {
  return isRecord(value) &&
    typeof value.const === "string"
    ? value.const
    : undefined;
}

function hasPlainStringSchema(value: unknown): boolean {
  return isRecord(value) && value.type === "string";
}

function hasNonEmptyStringSchema(value: unknown): boolean {
  return (
    isRecord(value) &&
    value.minLength === 1 &&
    value.type === "string"
  );
}

function hasCanonicalBase64Schema(value: unknown): boolean {
  return (
    isRecord(value) &&
    value.contentEncoding === "base64" &&
    value.minLength === 1 &&
    value.pattern === CANONICAL_BASE64_PATTERN &&
    value.type === "string"
  );
}

function uniqueStrings(value: readonly unknown[]): string[] | undefined {
  if (!value.every((item): item is string => typeof item === "string")) {
    return undefined;
  }
  return new Set(value).size === value.length ? [...value] : undefined;
}

function incompatibleContract(): Error {
  return new Error(
    "Project-owner signing credential schema snapshot is incompatible with this client."
  );
}
