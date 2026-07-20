/**
 * Owns durable browser storage for one API-scoped signing capability.
 *
 * IndexedDB receives only the non-extractable CryptoKey and public identity
 * metadata. The imported JSON and private-key encoding never cross this
 * boundary, so callers cannot accidentally make the exportable credential
 * document durable.
 */
import type { ImportedSigningCredential } from "./client-signing-credential";
import { isNonExtractableEd25519SigningKey } from "./ed25519-key";
import { hasExactKeys, isRecord } from "../protocol/object-shape";

const DATABASE_NAME = "nmr-gui-v1";
const DATABASE_VERSION = 1;
const STORE_NAME = "remembered-credentials";
const RECORD_KEY = "client-signing";
const RECORD_KEYS = Object.freeze([
  "key",
  "version",
  "apiOrigin",
  "credentialId",
  "principalRef",
  "publicKeyFingerprint",
  "signingKey"
]);

type RememberedCredentialRecord = Readonly<{
  key: typeof RECORD_KEY;
  version: typeof DATABASE_VERSION;
  apiOrigin: string;
  credentialId: string;
  principalRef: string;
  publicKeyFingerprint: string;
  signingKey: CryptoKey;
}>;

export type RememberedSigningCredential = Readonly<{
  apiOrigin: string;
  credential: ImportedSigningCredential;
}>;

export type RememberedSigningCredentialStore = Readonly<{
  read: () => Promise<RememberedSigningCredential | null>;
  remember: (
    apiOrigin: string,
    credential: ImportedSigningCredential
  ) => Promise<void>;
  forget: () => Promise<void>;
}>;

/** Browser implementation of the remembered credential replacement seam. */
export const browserRememberedSigningCredentialStore:
  RememberedSigningCredentialStore = Object.freeze({
    read: readRememberedSigningCredential,
    remember: rememberSigningCredential,
    forget: forgetRememberedSigningCredential
  });

async function readRememberedSigningCredential(): Promise<
  RememberedSigningCredential | null
> {
  const database = await openDatabase();
  if (database === null) return null;
  try {
    const value = await requestResult(
      database.transaction(STORE_NAME, "readonly")
        .objectStore(STORE_NAME)
        .get(RECORD_KEY)
    );
    if (value === undefined) return null;
    const record = requireRememberedCredentialRecord(value);
    return Object.freeze({
      apiOrigin: record.apiOrigin,
      credential: Object.freeze({
        credentialId: record.credentialId,
        ignoredDocumentKeys: Object.freeze([]),
        principalRef: record.principalRef,
        publicKeyFingerprint: record.publicKeyFingerprint,
        signingKey: record.signingKey
      })
    });
  } finally {
    database.close();
  }
}

async function rememberSigningCredential(
  apiOrigin: string,
  credential: ImportedSigningCredential
): Promise<void> {
  if (!isHttpsOrigin(apiOrigin)) {
    throw new Error(
      "A signing credential can be remembered only for an HTTPS API origin."
    );
  }
  if (!isNonExtractableEd25519SigningKey(credential.signingKey)) {
    throw new Error(
      "Only a non-extractable Ed25519 signing key can be remembered."
    );
  }
  const database = await requireDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).put({
      key: RECORD_KEY,
      version: DATABASE_VERSION,
      apiOrigin,
      credentialId: credential.credentialId,
      principalRef: credential.principalRef,
      publicKeyFingerprint: credential.publicKeyFingerprint,
      signingKey: credential.signingKey
    } satisfies RememberedCredentialRecord);
    await transactionCompletion(transaction);
  } finally {
    database.close();
  }
}

async function forgetRememberedSigningCredential(): Promise<void> {
  const database = await openDatabase();
  if (database === null) return;
  try {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).delete(RECORD_KEY);
    await transactionCompletion(transaction);
  } finally {
    database.close();
  }
}

function requireRememberedCredentialRecord(
  value: unknown
): RememberedCredentialRecord {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, RECORD_KEYS) ||
    value.key !== RECORD_KEY ||
    value.version !== DATABASE_VERSION ||
    typeof value.apiOrigin !== "string" ||
    !isHttpsOrigin(value.apiOrigin) ||
    typeof value.credentialId !== "string" ||
    value.credentialId === "" ||
    typeof value.principalRef !== "string" ||
    value.principalRef === "" ||
    typeof value.publicKeyFingerprint !== "string" ||
    value.publicKeyFingerprint === "" ||
    !isNonExtractableEd25519SigningKey(value.signingKey)
  ) {
    throw new Error("The remembered signing credential is invalid.");
  }
  return value as RememberedCredentialRecord;
}

function isHttpsOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.origin === value;
  } catch {
    return false;
  }
}

async function requireDatabase(): Promise<IDBDatabase> {
  const database = await openDatabase();
  if (database === null) {
    throw new Error(
      "Remembered credential storage is unavailable in this browser."
    );
  }
  return database;
}

async function openDatabase(): Promise<IDBDatabase | null> {
  if (globalThis.indexedDB === undefined) return null;
  const request = globalThis.indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
  request.onupgradeneeded = () => {
    const database = request.result;
    if (!database.objectStoreNames.contains(STORE_NAME)) {
      database.createObjectStore(STORE_NAME, { keyPath: "key" });
    }
  };
  return new Promise((resolve, reject) => {
    let settled = false;
    request.onsuccess = () => {
      if (settled) {
        request.result.close();
        return;
      }
      settled = true;
      resolve(request.result);
    };
    request.onerror = () => {
      if (settled) return;
      settled = true;
      reject(request.error ?? new Error(
        "Remembered credential database could not be opened."
      ));
    };
    request.onblocked = () => {
      if (settled) return;
      settled = true;
      reject(new Error("Remembered credential database upgrade is blocked."));
    };
  });
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(
      request.error ?? new Error(
        "Remembered credential storage request failed."
      )
    );
  });
}

function transactionCompletion(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(
      transaction.error ?? new Error(
        "Remembered credential storage transaction was aborted."
      )
    );
    transaction.onerror = () => reject(
      transaction.error ?? new Error(
        "Remembered credential storage transaction failed."
      )
    );
  });
}
