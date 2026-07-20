import {
  decodeBase64Der,
  decodePrivateKeyPem,
  importEd25519KeyPair,
  isCredentialRejectionError,
  type Ed25519CredentialSubtleCrypto
} from "./ed25519-key";
import {
  DuplicateJsonObjectNameError,
  parseJsonWithUniqueObjectNames
} from "../protocol/strict-json";
import { isRecord } from "../protocol/object-shape";
import { utf8ByteLength } from "../protocol/unicode";
import {
  isCredentialRef,
  PROJECT_OWNER_SIGNING_CONTRACT,
  type CredentialRef
} from "./project-owner-signing-contract";

export const CLIENT_SIGNING_DOCUMENT_MAX_UTF8_BYTES = 64 * 1024;

const ERROR_MESSAGES = {
  "document-too-large":
    "Client-signing credential import failed.\nThe document exceeds the 64 KiB limit.",
  "invalid-json":
    "Client-signing credential import failed.\nThe input is not valid JSON.",
  "invalid-document":
    "Client-signing credential import failed.\nThe document does not match the required API schema.",
  "malformed-pem":
    "Client-signing credential import failed.\nThe private signing key PEM is malformed.",
  "unsupported-algorithm":
    "Client-signing credential import failed.\nThe document declares an unsupported signing algorithm.",
  "unsupported-browser":
    "Client-signing credential import failed.\nThis browser does not support Ed25519 Web Crypto.",
  "unusable-key":
    "Client-signing credential import failed.\nThe supplied Ed25519 key material is unusable."
} as const;

type ClientSigningImportErrorKind = keyof typeof ERROR_MESSAGES;

export class ClientSigningImportError extends Error {
  readonly kind: ClientSigningImportErrorKind;

  constructor(kind: ClientSigningImportErrorKind) {
    super(ERROR_MESSAGES[kind]);
    this.name = "ClientSigningImportError";
    this.kind = kind;
  }
}

export type ImportedSigningCredential = Readonly<{
  credentialId: CredentialRef;
  ignoredDocumentKeys: readonly string[];
  principalRef: string;
  signingKey: CryptoKey;
  publicKeyFingerprint: string;
}>;

export type ClientSigningSubtleCrypto = Ed25519CredentialSubtleCrypto;

export async function importClientSigningJson(
  jsonText: string,
  subtle: ClientSigningSubtleCrypto | null = globalThis.crypto?.subtle ?? null
): Promise<ImportedSigningCredential> {
  if (!clientSigningDocumentFitsByteLimit(jsonText)) {
    throw new ClientSigningImportError("document-too-large");
  }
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
          (key) => !PROJECT_OWNER_SIGNING_CONTRACT.documentKeys.includes(key)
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

export function clientSigningDocumentFitsByteLimit(value: string): boolean {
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
    !PROJECT_OWNER_SIGNING_CONTRACT.documentKeys.every((key) => key in document) ||
    document.schema_id !== PROJECT_OWNER_SIGNING_CONTRACT.schemaId
  ) {
    throw new ClientSigningImportError("invalid-document");
  }
  if (typeof document.algorithm !== "string") {
    throw new ClientSigningImportError("invalid-document");
  }
  if (document.algorithm !== PROJECT_OWNER_SIGNING_CONTRACT.algorithm) {
    throw new ClientSigningImportError("unsupported-algorithm");
  }
  if (
    typeof document.principal_ref !== "string" ||
    document.principal_ref.length === 0 ||
    !isCredentialRef(document.credential_ref)
  ) {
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
    credentialId: document.credential_ref,
    principalRef: document.principal_ref,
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
