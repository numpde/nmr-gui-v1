// Project the private signing document schema into the exact facts consumed by
// credential import. Schema changes outside that supported contract fail before
// browser code is generated.

const SUPPORTED_SCHEMA_ID = "nmr.user.private_signing_credential.v1";
const SUPPORTED_ALGORITHM = "ed25519";
const SUPPORTED_SCHEMA_DIALECT = "https://json-schema.org/draft/2020-12/schema";
const USER_ID_PATTERN = "[a-z0-9]+(?:-[a-z0-9]+)*";
const USER_PRINCIPAL_REF_PATTERN =
  `^principal:user:${USER_ID_PATTERN}(?![\\s\\S])`;
const USER_CREDENTIAL_REF_PATTERN =
  `^credential:user:${USER_ID_PATTERN}:initial(?![\\s\\S])`;
const CONSUMED_DOCUMENT_FIELDS = [
  "schema_id",
  "principal_ref",
  "credential_ref",
  "algorithm",
  "public_key_spki_der_b64",
  "private_key_pkcs8_pem"
];
const SCHEMA_ANNOTATION_KEYWORDS = new Set([
  "$comment", "default", "deprecated", "description", "examples", "readOnly",
  "title", "writeOnly"
]);

export function buildUserSigningContractModel(value) {
  if (!isRecord(value) ||
      !hasOnlySupportedSchemaKeywords(value, [
        "$id", "$schema", "additionalProperties", "properties", "required", "type"
      ]) ||
      value.$schema !== SUPPORTED_SCHEMA_DIALECT || value.type !== "object" ||
      !Array.isArray(value.required) || !isRecord(value.properties)) {
    throw incompatibleContract();
  }
  const requiredKeys = uniqueStrings(value.required);
  if (requiredKeys === undefined ||
      !CONSUMED_DOCUMENT_FIELDS.every((field) => requiredKeys.includes(field))) {
    throw incompatibleContract();
  }
  const schemaId = exactStringConst(value.properties.schema_id);
  const algorithm = exactStringConst(value.properties.algorithm);
  const credentialRef = readStringContract(value.properties.credential_ref);
  const principalRef = readStringContract(value.properties.principal_ref);
  if (schemaId !== SUPPORTED_SCHEMA_ID || value.$id !== schemaId ||
      algorithm !== SUPPORTED_ALGORITHM || credentialRef === undefined ||
      principalRef === undefined ||
      credentialRef.pattern !== USER_CREDENTIAL_REF_PATTERN ||
      principalRef.pattern !== USER_PRINCIPAL_REF_PATTERN ||
      !hasNonEmptyStringSchema(value.properties.private_key_pkcs8_pem) ||
      !hasPublicKeySchema(value.properties.public_key_spki_der_b64)) {
    throw incompatibleContract();
  }

  const validatorSchemaId = "urn:nmr-gui:generated:UserSigningCredentialDocument";
  return Object.freeze({
    facts: Object.freeze({
      algorithm,
      consumedDocumentKeys: Object.freeze([...CONSUMED_DOCUMENT_FIELDS]),
      credentialRef,
      principalRef,
      schemaId
    }),
    validator: Object.freeze({
      exportName: "validateUserSigningCredentialDocument",
      schemaId: validatorSchemaId,
      schema: {
        $id: validatorSchemaId,
        type: "object",
        properties: Object.fromEntries(
          CONSUMED_DOCUMENT_FIELDS.map((name) => [name, value.properties[name]])
        ),
        required: [...CONSUMED_DOCUMENT_FIELDS],
        additionalProperties: true
      },
      valueType: "record"
    })
  });
}

function exactStringConst(value) {
  return isRecord(value) && typeof value.const === "string" &&
    hasOnlySupportedSchemaKeywords(value, ["const"])
    ? value.const
    : undefined;
}

function readStringContract(value) {
  if (!isRecord(value) ||
      !hasOnlySupportedSchemaKeywords(value, ["maxLength", "pattern", "type"]) ||
      value.type !== "string" || !Number.isSafeInteger(value.maxLength) ||
      value.maxLength < 1 || typeof value.pattern !== "string") {
    return undefined;
  }
  try {
    new RegExp(value.pattern, "u");
  } catch {
    return undefined;
  }
  return Object.freeze({ maxLength: value.maxLength, pattern: value.pattern });
}

function hasNonEmptyStringSchema(value) {
  return isRecord(value) &&
    hasOnlySupportedSchemaKeywords(value, ["minLength", "type"]) &&
    value.minLength === 1 && value.type === "string";
}

function hasPublicKeySchema(value) {
  if (!isRecord(value) ||
      !hasOnlySupportedSchemaKeywords(
        value,
        ["contentEncoding", "minLength", "pattern", "type"]
      ) || value.contentEncoding !== "base64" || value.minLength !== 1 ||
      value.type !== "string" || typeof value.pattern !== "string") {
    return false;
  }
  try {
    new RegExp(value.pattern, "u");
    return true;
  } catch {
    return false;
  }
}

function hasOnlySupportedSchemaKeywords(value, supportedKeywords) {
  return Object.keys(value).every((key) =>
    supportedKeywords.includes(key) || SCHEMA_ANNOTATION_KEYWORDS.has(key)
  );
}

function uniqueStrings(value) {
  if (!value.every((item) => typeof item === "string")) return undefined;
  return new Set(value).size === value.length ? [...value] : undefined;
}

function incompatibleContract() {
  return new Error(
    "User signing credential schema snapshot is incompatible with this client."
  );
}

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
