import {
  decodeBase64Der,
  decodePrivateKeyPem,
  importEd25519KeyPair,
  isNotSupportedErrorLike,
  type Ed25519CredentialSubtleCrypto
} from "./ed25519-key";
import {
  DuplicateJsonObjectNameError,
  parseJsonWithUniqueObjectNames
} from "../protocol/strict-json";

const CLIENT_SIGNING_SCHEMA_ID = "nmr.authority_bootstrap.client_signing.v1";

const ERROR_MESSAGES = {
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

export type ImportedSigningCredential = {
  credentialId: string;
  principalRef: string;
  signingKey: CryptoKey;
  publicKeyFingerprint: string;
};

export type ClientSigningSubtleCrypto = Ed25519CredentialSubtleCrypto;

export async function importClientSigningJson(
  jsonText: string,
  subtle: ClientSigningSubtleCrypto | null = globalThis.crypto?.subtle ?? null
): Promise<ImportedSigningCredential> {
  const document = parseJsonDocument(jsonText);
  const validated = validateClientSigningDocument(document);
  const privateKeyPkcs8Der = decodePrivatePem(validated.privateKeyPem);
  const publicKeySpkiDer = decodePublicSpki(validated.publicKeyBase64);

  if (subtle === null) {
    throw new ClientSigningImportError("unsupported-browser");
  }

  try {
    const imported = await importEd25519KeyPair(
      privateKeyPkcs8Der,
      publicKeySpkiDer,
      subtle
    );
    return {
      credentialId: validated.credentialId,
      principalRef: validated.principalRef,
      signingKey: imported.signingKey,
      publicKeyFingerprint: imported.publicKeyFingerprint
    };
  } catch (error) {
    if (isNotSupportedErrorLike(error)) {
      throw new ClientSigningImportError("unsupported-browser");
    }
    throw new ClientSigningImportError("unusable-key");
  }
}

type ClientSigningDocument = {
  credentialId: string;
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
    throw new ClientSigningImportError("invalid-json");
  }

  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new ClientSigningImportError("invalid-document");
  }
  return value as Record<string, unknown>;
}

function validateClientSigningDocument(
  document: Record<string, unknown>
): ClientSigningDocument {
  if (document.schema_id !== CLIENT_SIGNING_SCHEMA_ID) {
    throw new ClientSigningImportError("invalid-document");
  }
  if (typeof document.algorithm !== "string") {
    throw new ClientSigningImportError("invalid-document");
  }
  if (document.algorithm !== "ed25519") {
    throw new ClientSigningImportError("unsupported-algorithm");
  }
  if (
    document.profile !== "dev" &&
    document.profile !== "run"
  ) {
    throw new ClientSigningImportError("invalid-document");
  }
  const expectedPrincipalRef = `principal:nmr-${document.profile}`;
  if (document.principal_ref !== expectedPrincipalRef) {
    throw new ClientSigningImportError("invalid-document");
  }
  const expectedCredentialRef = `credential:nmr-${document.profile}-ed25519`;
  if (document.credential_ref !== expectedCredentialRef) {
    throw new ClientSigningImportError("invalid-document");
  }
  if (typeof document.private_key_pkcs8_pem !== "string") {
    throw new ClientSigningImportError("invalid-document");
  }
  if (typeof document.public_key_spki_der_b64 !== "string") {
    throw new ClientSigningImportError("invalid-document");
  }

  return {
    credentialId: document.credential_ref,
    principalRef: expectedPrincipalRef,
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
