import userSigningSchema from "../../../api-contract/user_private_signing.v1.schema.json";
import { CANONICAL_BASE64_PATTERN } from "../protocol/canonical-base64";
import { isRecord } from "../protocol/object-shape";

const SUPPORTED_SCHEMA_ID = "nmr.user.private_signing_credential.v1";
const SUPPORTED_ALGORITHM = "ed25519";
const SUPPORTED_SCHEMA_DIALECT =
  "https://json-schema.org/draft/2020-12/schema";
const USER_PRINCIPAL_PREFIX = "principal:user:";
const USER_CREDENTIAL_PREFIX = "credential:user:";
const INITIAL_CREDENTIAL_SUFFIX = ":initial";
const USER_ID_PATTERN = "[a-z0-9]+(?:-[a-z0-9]+)*";
const USER_PRINCIPAL_REF_PATTERN =
  `^${USER_PRINCIPAL_PREFIX}${USER_ID_PATTERN}(?![\\s\\S])`;
const USER_CREDENTIAL_REF_PATTERN =
  `^${USER_CREDENTIAL_PREFIX}${USER_ID_PATTERN}${INITIAL_CREDENTIAL_SUFFIX}(?![\\s\\S])`;
const CONSUMED_DOCUMENT_FIELDS = [
  "schema_id",
  "principal_ref",
  "credential_ref",
  "algorithm",
  "public_key_spki_der_b64",
  "private_key_pkcs8_pem"
] as const;
const SCHEMA_ANNOTATION_KEYWORDS = new Set([
  "$comment",
  "default",
  "deprecated",
  "description",
  "examples",
  "readOnly",
  "title",
  "writeOnly"
]);

type UserSigningImportContract = Readonly<{
  algorithm: string;
  credentialRef: StringContract<CredentialRef>;
  consumedDocumentKeys: readonly string[];
  matchesIdentity: (
    candidate: UserSigningIdentityCandidate
  ) => candidate is UserSigningIdentity;
  principalRef: StringContract<string>;
  schemaId: string;
}>;

type StringContract<Value extends string> = Readonly<{
  maxLength: number;
  pattern: string;
  matches: (value: unknown) => value is Value;
}>;

declare const CREDENTIAL_REF_TYPE: unique symbol;

export type CredentialRef = string & {
  readonly [CREDENTIAL_REF_TYPE]: true;
};

export type UserSigningIdentityCandidate = Readonly<{
  credentialRef: unknown;
  principalRef: unknown;
}>;

export type UserSigningIdentity = Readonly<{
  credentialRef: CredentialRef;
  principalRef: string;
}>;

export const USER_SIGNING_IMPORT_CONTRACT =
  readUserSigningImportContract(userSigningSchema);

export function readUserSigningImportContract(
  value: unknown
): UserSigningImportContract {
  if (
    !isRecord(value) ||
    !hasOnlySupportedSchemaKeywords(value, [
      "$id",
      "$schema",
      "additionalProperties",
      "properties",
      "required",
      "type"
    ]) ||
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
    !CONSUMED_DOCUMENT_FIELDS.every((field) => requiredKeys.includes(field))
  ) {
    throw incompatibleContract();
  }
  const schemaId = exactStringConst(value.properties.schema_id);
  const algorithm = exactStringConst(value.properties.algorithm);
  if (
    schemaId === undefined ||
    value.$id !== schemaId ||
    schemaId !== SUPPORTED_SCHEMA_ID ||
    algorithm !== SUPPORTED_ALGORITHM
  ) {
    throw incompatibleContract();
  }
  const credentialRef = readStringContract<CredentialRef>(
    value.properties.credential_ref
  );
  const principalRef = readStringContract<string>(
    value.properties.principal_ref
  );
  if (
    credentialRef === undefined ||
    principalRef === undefined ||
    credentialRef.pattern !== USER_CREDENTIAL_REF_PATTERN ||
    principalRef.pattern !== USER_PRINCIPAL_REF_PATTERN ||
    !hasNonEmptyStringSchema(value.properties.private_key_pkcs8_pem) ||
    !hasCanonicalBase64Schema(value.properties.public_key_spki_der_b64)
  ) {
    throw incompatibleContract();
  }
  return Object.freeze({
    algorithm,
    credentialRef,
    consumedDocumentKeys: Object.freeze([...CONSUMED_DOCUMENT_FIELDS]),
    matchesIdentity: (
      candidate: UserSigningIdentityCandidate
    ): candidate is UserSigningIdentity =>
      credentialRef.matches(candidate.credentialRef) &&
      principalRef.matches(candidate.principalRef) &&
      candidate.credentialRef === credentialRefFor(candidate.principalRef),
    principalRef,
    schemaId
  });
}

export function isCredentialRef(value: unknown): value is CredentialRef {
  return USER_SIGNING_IMPORT_CONTRACT.credentialRef.matches(value);
}

export function requireCredentialRef(
  description: string,
  value: unknown
): CredentialRef {
  if (!isCredentialRef(value)) {
    throw new Error(
      `${description} must match the user signing credential schema.`
    );
  }
  return value;
}

export function matchesUserSigningIdentity(
  candidate: UserSigningIdentityCandidate
): candidate is UserSigningIdentity {
  return USER_SIGNING_IMPORT_CONTRACT.matchesIdentity(candidate);
}

function credentialRefFor(principalRef: string): string {
  return USER_CREDENTIAL_PREFIX +
    principalRef.slice(USER_PRINCIPAL_PREFIX.length) +
    INITIAL_CREDENTIAL_SUFFIX;
}

function exactStringConst(value: unknown): string | undefined {
  return isRecord(value) &&
    typeof value.const === "string" &&
    hasOnlySupportedSchemaKeywords(value, ["const"])
    ? value.const
    : undefined;
}

function readStringContract<Value extends string>(
  value: unknown
): StringContract<Value> | undefined {
  if (
    !isRecord(value) ||
    !hasOnlySupportedSchemaKeywords(value, ["maxLength", "pattern", "type"]) ||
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
    matches: (candidate: unknown): candidate is Value =>
      typeof candidate === "string" &&
      [...candidate].length <= maxLength &&
      regexp.test(candidate)
  });
}

function hasNonEmptyStringSchema(value: unknown): boolean {
  return (
    isRecord(value) &&
    hasOnlySupportedSchemaKeywords(value, ["minLength", "type"]) &&
    value.minLength === 1 &&
    value.type === "string"
  );
}

function hasCanonicalBase64Schema(value: unknown): boolean {
  return (
    isRecord(value) &&
    hasOnlySupportedSchemaKeywords(
      value,
      ["contentEncoding", "minLength", "pattern", "type"]
    ) &&
    value.contentEncoding === "base64" &&
    value.minLength === 1 &&
    value.pattern === CANONICAL_BASE64_PATTERN &&
    value.type === "string"
  );
}

function hasOnlySupportedSchemaKeywords(
  value: Readonly<Record<string, unknown>>,
  supportedKeywords: readonly string[]
): boolean {
  return Object.keys(value).every((key) =>
    supportedKeywords.includes(key) || SCHEMA_ANNOTATION_KEYWORDS.has(key)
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
    "User signing credential schema snapshot is incompatible with this client."
  );
}
