import {
  decodeBase64Der,
  decodePrivateKeyPem,
  importEd25519KeyPair,
  isCredentialRejectionError,
  type Ed25519CredentialSubtleCrypto,
  type Ed25519PublicKeyFingerprint
} from "./ed25519-key";
import {
  DuplicateJsonObjectNameError,
  parseJsonWithUniqueObjectNames
} from "../protocol/strict-json";
import { isRecord } from "../protocol/object-shape";
import { utf8ByteLength } from "../protocol/unicode";
import {
  userSigningImportContract,
  USER_SIGNING_IMPORT_CONTRACT,
  type CredentialRef
} from "./user-signing-import-contract";

export const CLIENT_SIGNING_DOCUMENT_MAX_UTF8_BYTES = 64 * 1024;

declare const clientSigningDocumentByteLimitBrand: unique symbol;

export type ByteBoundedClientSigningDocumentText = string & Readonly<{
  [clientSigningDocumentByteLimitBrand]: true;
}>;

const IMPORT_ERROR_PREFIX = "The credential could not be loaded.";
const ERROR_REASONS = {
  "document-too-large":
    "The document exceeds the 64 KiB limit.",
  "invalid-json":
    "The credential text is not valid JSON. Ask the sender for the complete JSON document.",
  "unsupported-schema":
    "This credential document has an unsupported schema. This workspace accepts v1 and v2 user signing credentials. Ask the sender to check the document format.",
  "invalid-document":
    "Required credential fields are missing or invalid. Ask the sender to check the credential document.",
  "malformed-pem":
    "The private signing key PEM is malformed. Ask the sender to check the credential document.",
  "unsupported-algorithm":
    "Only Ed25519 signing credentials are supported. Ask the sender for an Ed25519 credential document.",
  "unsupported-browser":
    "This browser does not support Ed25519 Web Crypto. Use a browser with Ed25519 Web Crypto support.",
  "unusable-key":
    "The supplied Ed25519 key material is unusable. Ask the sender to check the key pair."
} as const;

type ClientSigningImportErrorKind = keyof typeof ERROR_REASONS;

export class ClientSigningImportError extends Error {
  readonly kind: ClientSigningImportErrorKind;

  constructor(kind: ClientSigningImportErrorKind) {
    super(`${IMPORT_ERROR_PREFIX}\n${ERROR_REASONS[kind]}`);
    this.name = "ClientSigningImportError";
    this.kind = kind;
  }
}

export type ImportedSigningCredential = Readonly<{
  credentialId: CredentialRef;
  ignoredDocumentKeys: readonly string[];
  principalRef: string;
  signingKey: CryptoKey;
  publicKeyFingerprint: Ed25519PublicKeyFingerprint;
}>;

export type ClientSigningSubtleCrypto = Ed25519CredentialSubtleCrypto;

export function clientSigningDocumentHasExpectedShape(jsonText: string): boolean {
  if (!clientSigningDocumentFitsByteLimit(jsonText)) return false;
  try {
    validateClientSigningDocument(parseJsonDocument(jsonText));
    return true;
  } catch (error) {
    if (error instanceof ClientSigningImportError) return false;
    throw error;
  }
}

export async function importClientSigningJson(
  jsonText: ByteBoundedClientSigningDocumentText,
  subtle: ClientSigningSubtleCrypto | null = globalThis.crypto?.subtle ?? null
): Promise<ImportedSigningCredential> {
  const document = parseJsonDocument(jsonText);
  const validated = validateClientSigningDocument(document);
  const privateKeyPkcs8Der = decodePrivatePem(validated.privateKeyPem);
  try {
    const publicKeySpkiDer = decodePublicSpki(validated.publicKeyBase64);
    if (subtle === null) {
      throw new ClientSigningImportError("unsupported-browser");
    }
    const imported = await importEd25519KeyPair(
      privateKeyPkcs8Der,
      publicKeySpkiDer,
      subtle
    );
    return Object.freeze({
      credentialId: validated.credentialId,
      ignoredDocumentKeys: Object.freeze(
        Object.keys(document).filter(
          (key) =>
            !USER_SIGNING_IMPORT_CONTRACT.consumedDocumentKeys.includes(key)
        )
      ),
      principalRef: validated.principalRef,
      signingKey: imported.signingKey,
      publicKeyFingerprint: imported.publicKeyFingerprint
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "NotSupportedError") {
      throw new ClientSigningImportError("unsupported-browser");
    }
    if (isCredentialRejectionError(error)) {
      throw new ClientSigningImportError("unusable-key");
    }
    throw error;
  } finally {
    privateKeyPkcs8Der.fill(0);
  }
}

export function clientSigningDocumentFitsByteLimit(
  value: string
): value is ByteBoundedClientSigningDocumentText {
  return (
    value.length <= CLIENT_SIGNING_DOCUMENT_MAX_UTF8_BYTES &&
    utf8ByteLength(value) <= CLIENT_SIGNING_DOCUMENT_MAX_UTF8_BYTES
  );
}

type ClientSigningDocument = {
  credentialId: CredentialRef;
  principalRef: string;
  privateKeyPem: string;
  publicKeyBase64: string;
};

function parseJsonDocument(jsonText: string): Record<string, unknown> {
  let value: unknown;
  try {
    value = parseJsonWithUniqueObjectNames(jsonText);
  } catch (error) {
    if (error instanceof DuplicateJsonObjectNameError) {
      throw new ClientSigningImportError("invalid-document");
    }
    if (error instanceof SyntaxError) {
      throw new ClientSigningImportError("invalid-json");
    }
    throw error;
  }

  if (!isRecord(value)) {
    throw new ClientSigningImportError("invalid-document");
  }
  return value;
}

function validateClientSigningDocument(
  document: Record<string, unknown>
): ClientSigningDocument {
  if (
    !USER_SIGNING_IMPORT_CONTRACT.consumedDocumentKeys.every(
      (key) => key in document
    )
  ) {
    throw new ClientSigningImportError("invalid-document");
  }
  const contract = userSigningImportContract(document.schema_id);
  if (contract === undefined) {
    throw new ClientSigningImportError("unsupported-schema");
  }
  if (typeof document.algorithm !== "string") {
    throw new ClientSigningImportError("invalid-document");
  }
  if (document.algorithm !== USER_SIGNING_IMPORT_CONTRACT.algorithm) {
    throw new ClientSigningImportError("unsupported-algorithm");
  }
  if (!contract.validateDocument(document)) {
    throw new ClientSigningImportError("invalid-document");
  }
  const identity = {
    credentialRef: document.credential_ref,
    principalRef: document.principal_ref
  };
  if (!contract.matchesIdentity(identity)) {
    throw new ClientSigningImportError("invalid-document");
  }
  if (
    typeof document.private_key_pkcs8_pem !== "string" ||
    document.private_key_pkcs8_pem.length === 0
  ) {
    throw new ClientSigningImportError("invalid-document");
  }
  if (
    typeof document.public_key_spki_der_b64 !== "string" ||
    document.public_key_spki_der_b64.length === 0
  ) {
    throw new ClientSigningImportError("invalid-document");
  }

  return {
    credentialId: identity.credentialRef,
    principalRef: identity.principalRef,
    privateKeyPem: document.private_key_pkcs8_pem,
    publicKeyBase64: document.public_key_spki_der_b64
  };
}

function decodePrivatePem(value: string): Uint8Array {
  try {
    return decodePrivateKeyPem(value);
  } catch {
    throw new ClientSigningImportError("malformed-pem");
  }
}

function decodePublicSpki(value: string): Uint8Array {
  try {
    return decodeBase64Der(value);
  } catch {
    throw new ClientSigningImportError("invalid-document");
  }
}
