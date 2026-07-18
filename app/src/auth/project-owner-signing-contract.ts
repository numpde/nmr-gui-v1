import projectOwnerSigningSchema from "../../../api-contract/project_owner_private_signing.v1.schema.json";
import {
  requirePrincipalRef,
  type PrincipalRef
} from "../api/principal-ref";
import { CANONICAL_BASE64_PATTERN } from "../protocol/canonical-base64";
import { hasExactKeys, isRecord } from "../protocol/object-shape";

const SUPPORTED_SCHEMA_ID = "nmr.authority_bootstrap.client_signing.v1";
const SUPPORTED_ALGORITHM = "ed25519";
const SUPPORTED_SCHEMA_DIALECT =
  "https://json-schema.org/draft/2020-12/schema";
const DOCUMENT_FIELDS = [
  "schema_id",
  "profile",
  "principal_ref",
  "credential_ref",
  "algorithm",
  "public_key_spki_der_b64",
  "private_key_pkcs8_pem"
] as const;

export type ProjectOwnerSigningBinding = Readonly<{
  profile: string;
  credentialId: string;
  principalRef: PrincipalRef;
}>;

export type ProjectOwnerSigningContract = Readonly<{
  algorithm: string;
  bindings: readonly ProjectOwnerSigningBinding[];
  documentKeys: readonly string[];
  schemaId: string;
}>;

export const PROJECT_OWNER_SIGNING_CONTRACT =
  readProjectOwnerSigningContract(projectOwnerSigningSchema);

export function readProjectOwnerSigningContract(
  value: unknown
): ProjectOwnerSigningContract {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, [
      "$id",
      "$schema",
      "additionalProperties",
      "description",
      "oneOf",
      "properties",
      "required",
      "type"
    ]) ||
    value.$schema !== SUPPORTED_SCHEMA_DIALECT ||
    value.type !== "object" ||
    value.additionalProperties !== false ||
    !Array.isArray(value.required) ||
    !isRecord(value.properties) ||
    !Array.isArray(value.oneOf)
  ) {
    throw incompatibleContract();
  }
  const documentKeys = uniqueStrings(value.required);
  if (
    documentKeys === undefined ||
    !sameStringSet(documentKeys, DOCUMENT_FIELDS) ||
    !sameStringSet(Object.keys(value.properties), documentKeys)
  ) {
    throw incompatibleContract();
  }
  const schemaId = stringConst(value.properties.schema_id);
  const algorithm = stringConst(value.properties.algorithm);
  const profileSchema = value.properties.profile;
  if (
    schemaId === undefined ||
    value.$id !== schemaId ||
    schemaId !== SUPPORTED_SCHEMA_ID ||
    algorithm === undefined ||
    algorithm !== SUPPORTED_ALGORITHM ||
    !isRecord(profileSchema) ||
    !hasExactKeys(profileSchema, ["enum", "type"]) ||
    profileSchema.type !== "string" ||
    !Array.isArray(profileSchema.enum)
  ) {
    throw incompatibleContract();
  }
  const profiles = uniqueStrings(profileSchema.enum);
  if (
    profiles === undefined ||
    profiles.length === 0 ||
    !hasPlainStringSchema(value.properties.credential_ref) ||
    !hasPlainStringSchema(value.properties.principal_ref) ||
    !hasNonEmptyStringSchema(value.properties.private_key_pkcs8_pem) ||
    !hasCanonicalBase64Schema(value.properties.public_key_spki_der_b64)
  ) {
    throw incompatibleContract();
  }
  const bindingsByProfile = new Map<
    string,
    { credentialId: string; principalRef: PrincipalRef }
  >();
  for (const branch of value.oneOf) {
    if (
      !isRecord(branch) ||
      !hasExactKeys(branch, ["properties"]) ||
      !isRecord(branch.properties) ||
      !hasExactKeys(branch.properties, [
        "credential_ref",
        "principal_ref",
        "profile"
      ])
    ) {
      throw incompatibleContract();
    }
    const profile = stringConst(branch.properties.profile);
    const principalRefValue = stringConst(branch.properties.principal_ref);
    const credentialId = stringConst(branch.properties.credential_ref);
    if (
      profile === undefined ||
      principalRefValue === undefined ||
      credentialId === undefined ||
      bindingsByProfile.has(profile)
    ) {
      throw incompatibleContract();
    }
    let principalRef: PrincipalRef;
    try {
      principalRef = requirePrincipalRef(
        "Project-owner signing principal reference",
        principalRefValue
      );
    } catch {
      throw incompatibleContract();
    }
    bindingsByProfile.set(profile, { credentialId, principalRef });
  }
  if (!sameStringSet([...bindingsByProfile.keys()], profiles)) {
    throw incompatibleContract();
  }
  const bindings = [...bindingsByProfile].map(
    ([profile, binding]): ProjectOwnerSigningBinding => Object.freeze({
      profile,
      ...binding
    })
  );
  return Object.freeze({
    algorithm,
    bindings: Object.freeze(bindings),
    documentKeys: Object.freeze(documentKeys),
    schemaId
  });
}

function stringConst(value: unknown): string | undefined {
  return isRecord(value) &&
    hasExactKeys(value, ["const"]) &&
    typeof value.const === "string"
    ? value.const
    : undefined;
}

function hasPlainStringSchema(value: unknown): boolean {
  return (
    isRecord(value) &&
    hasExactKeys(value, ["type"]) &&
    value.type === "string"
  );
}

function hasNonEmptyStringSchema(value: unknown): boolean {
  return (
    isRecord(value) &&
    hasExactKeys(value, ["minLength", "type"]) &&
    value.minLength === 1 &&
    value.type === "string"
  );
}

function hasCanonicalBase64Schema(value: unknown): boolean {
  return (
    isRecord(value) &&
    hasExactKeys(value, [
      "contentEncoding",
      "minLength",
      "pattern",
      "type"
    ]) &&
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

function sameStringSet(
  left: readonly string[],
  right: readonly string[]
): boolean {
  return (
    left.length === right.length &&
    left.every((item) => right.includes(item))
  );
}

function incompatibleContract(): Error {
  return new Error(
    "Project-owner signing credential schema snapshot is incompatible with this client."
  );
}
