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
const DATABASE_VERSION = 2;
const STORE_NAME = "remembered-credentials";
const RECORD_KEY = "client-signing";
const RECORD_VERSION = 2;
const LEGACY_RECORD_VERSION = 1;
const ENVELOPE_KEYS = Object.freeze([
  "key",
  "version",
  "revision",
  "remembered"
]);
const STORED_CREDENTIAL_KEYS = Object.freeze([
  "apiOrigin",
  "credentialId",
  "principalRef",
  "publicKeyFingerprint",
  "signingKey"
]);
const LEGACY_RECORD_KEYS = Object.freeze([
  "key",
  "version",
  ...STORED_CREDENTIAL_KEYS
]);

type StoredSigningCredential = Readonly<{
  apiOrigin: string;
  credentialId: string;
  principalRef: string;
  publicKeyFingerprint: string;
  signingKey: CryptoKey;
}>;

type RememberedCredentialEnvelope = Readonly<{
  key: typeof RECORD_KEY;
  version: typeof RECORD_VERSION;
  revision: number;
  remembered: StoredSigningCredential | null;
}>;

type LegacyRememberedCredentialRecord = StoredSigningCredential & Readonly<{
  key: typeof RECORD_KEY;
  version: typeof LEGACY_RECORD_VERSION;
}>;

export type RememberedSigningCredential = Readonly<{
  apiOrigin: string;
  credential: ImportedSigningCredential;
}>;

export type RememberedSigningCredentialSnapshot = Readonly<{
  revision: number;
  remembered: RememberedSigningCredential | null;
}>;

export type RememberedSigningCredentialReplacementResult =
  | Readonly<{
      kind: "replaced";
      snapshot: RememberedSigningCredentialSnapshot;
    }>
  | Readonly<{
      kind: "conflict";
      snapshot: RememberedSigningCredentialSnapshot;
    }>;

export type RememberedSigningCredentialStore = Readonly<{
  read: () => Promise<RememberedSigningCredentialSnapshot>;
  replace: (
    expectedRevision: number,
    remembered: RememberedSigningCredential | null
  ) => Promise<RememberedSigningCredentialReplacementResult>;
}>;

/** Browser implementation of the remembered credential replacement seam. */
export const browserRememberedSigningCredentialStore:
  RememberedSigningCredentialStore = Object.freeze({
    read: readRememberedSigningCredential,
    replace: replaceRememberedSigningCredential
  });

async function readRememberedSigningCredential(): Promise<
  RememberedSigningCredentialSnapshot
> {
  const database = await openDatabase();
  if (database === null) return emptySnapshot();
  try {
    const transaction = database.transaction(STORE_NAME, "readonly");
    const completion = observedTransactionCompletion(transaction);
    const value = await requestResult(
      transaction.objectStore(STORE_NAME).get(RECORD_KEY)
    );
    await completion;
    return snapshotFromEnvelope(requireEnvelope(value));
  } finally {
    database.close();
  }
}

async function replaceRememberedSigningCredential(
  expectedRevision: number,
  remembered: RememberedSigningCredential | null
): Promise<RememberedSigningCredentialReplacementResult> {
  requireRevision("Expected remembered-credential revision", expectedRevision);
  const replacement = remembered === null
    ? null
    : requireRememberedCredential(remembered);
  const database = await openDatabase();
  if (database === null) {
    if (replacement === null && expectedRevision === 0) {
      return Object.freeze({ kind: "replaced", snapshot: emptySnapshot() });
    }
    throw new Error(
      "Remembered credential storage is unavailable in this browser."
    );
  }
  try {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    const completion = observedTransactionCompletion(transaction);
    const store = transaction.objectStore(STORE_NAME);
    const currentEnvelope = requireEnvelope(
      await requestResult(store.get(RECORD_KEY))
    );
    const current = snapshotFromEnvelope(currentEnvelope);
    if (current.revision !== expectedRevision) {
      await completion;
      return Object.freeze({ kind: "conflict", snapshot: current });
    }
    if (current.revision === Number.MAX_SAFE_INTEGER) {
      await completion;
      throw new Error("Remembered-credential revision is exhausted.");
    }
    const envelope = Object.freeze({
      key: RECORD_KEY,
      version: RECORD_VERSION,
      revision: current.revision + 1,
      remembered: replacement === null
        ? null
        : storedCredential(replacement)
    } satisfies RememberedCredentialEnvelope);
    store.put(envelope);
    await completion;
    return Object.freeze({
      kind: "replaced",
      snapshot: snapshotFromEnvelope(envelope)
    });
  } finally {
    database.close();
  }
}

function observedTransactionCompletion(
  transaction: IDBTransaction
): Promise<void> {
  const completion = transactionCompletion(transaction);
  void completion.catch(() => undefined);
  return completion;
}

function requireEnvelope(value: unknown): RememberedCredentialEnvelope {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ENVELOPE_KEYS) ||
    value.key !== RECORD_KEY ||
    value.version !== RECORD_VERSION
  ) {
    throw new Error("The remembered signing credential envelope is invalid.");
  }
  const revision = requireRevision(
    "Remembered-credential revision",
    value.revision
  );
  const remembered = value.remembered === null
    ? null
    : requireStoredCredential(value.remembered);
  return Object.freeze({
    key: RECORD_KEY,
    version: RECORD_VERSION,
    revision,
    remembered
  });
}

function snapshotFromEnvelope(
  envelope: RememberedCredentialEnvelope
): RememberedSigningCredentialSnapshot {
  return Object.freeze({
    revision: envelope.revision,
    remembered: envelope.remembered === null
      ? null
      : rememberedCredential(envelope.remembered)
  });
}

function emptyEnvelope(): RememberedCredentialEnvelope {
  return Object.freeze({
    key: RECORD_KEY,
    version: RECORD_VERSION,
    revision: 0,
    remembered: null
  });
}

function emptySnapshot(): RememberedSigningCredentialSnapshot {
  return Object.freeze({ revision: 0, remembered: null });
}

function storedCredential(
  remembered: RememberedSigningCredential
): StoredSigningCredential {
  return Object.freeze({
    apiOrigin: remembered.apiOrigin,
    credentialId: remembered.credential.credentialId,
    principalRef: remembered.credential.principalRef,
    publicKeyFingerprint: remembered.credential.publicKeyFingerprint,
    signingKey: remembered.credential.signingKey
  });
}

function rememberedCredential(
  stored: StoredSigningCredential
): RememberedSigningCredential {
  return Object.freeze({
    apiOrigin: stored.apiOrigin,
    credential: Object.freeze({
      credentialId: stored.credentialId,
      ignoredDocumentKeys: Object.freeze([]),
      principalRef: stored.principalRef,
      publicKeyFingerprint: stored.publicKeyFingerprint,
      signingKey: stored.signingKey
    })
  });
}

function requireRememberedCredential(
  remembered: RememberedSigningCredential
): RememberedSigningCredential {
  requireStoredCredential(storedCredential(remembered));
  return Object.freeze({
    apiOrigin: remembered.apiOrigin,
    credential: remembered.credential
  });
}

function requireStoredCredential(value: unknown): StoredSigningCredential {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, STORED_CREDENTIAL_KEYS) ||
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
    throw new Error(
      "Only an HTTPS-scoped non-extractable Ed25519 signing credential can be remembered."
    );
  }
  return Object.freeze({
    apiOrigin: value.apiOrigin,
    credentialId: value.credentialId,
    principalRef: value.principalRef,
    publicKeyFingerprint: value.publicKeyFingerprint,
    signingKey: value.signingKey
  });
}

function requireLegacyRecord(value: unknown): LegacyRememberedCredentialRecord {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, LEGACY_RECORD_KEYS) ||
    value.key !== RECORD_KEY ||
    value.version !== LEGACY_RECORD_VERSION
  ) {
    throw new Error("The previous remembered signing credential is invalid.");
  }
  const stored = requireStoredCredential({
    apiOrigin: value.apiOrigin,
    credentialId: value.credentialId,
    principalRef: value.principalRef,
    publicKeyFingerprint: value.publicKeyFingerprint,
    signingKey: value.signingKey
  });
  return Object.freeze({
    key: RECORD_KEY,
    version: LEGACY_RECORD_VERSION,
    ...stored
  });
}

function requireRevision(name: string, value: unknown): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0) {
    throw new Error(`${name} must be a non-negative safe integer.`);
  }
  return value as number;
}

function isHttpsOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.origin === value;
  } catch {
    return false;
  }
}

async function openDatabase(): Promise<IDBDatabase | null> {
  if (globalThis.indexedDB === undefined) return null;
  const request = globalThis.indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
  request.onupgradeneeded = () => {
    const database = request.result;
    const transaction = request.transaction;
    if (transaction === null) {
      throw new Error("Remembered credential database upgrade has no transaction.");
    }
    if (!database.objectStoreNames.contains(STORE_NAME)) {
      database.createObjectStore(STORE_NAME, { keyPath: "key" })
        .put(emptyEnvelope());
      return;
    }
    const store = transaction.objectStore(STORE_NAME);
    const legacyRequest = store.get(RECORD_KEY);
    legacyRequest.onsuccess = () => {
      if (legacyRequest.result === undefined) {
        store.put(emptyEnvelope());
        return;
      }
      const legacy = requireLegacyRecord(legacyRequest.result);
      store.put({
        key: RECORD_KEY,
        version: RECORD_VERSION,
        revision: 0,
        remembered: Object.freeze({
          apiOrigin: legacy.apiOrigin,
          credentialId: legacy.credentialId,
          principalRef: legacy.principalRef,
          publicKeyFingerprint: legacy.publicKeyFingerprint,
          signingKey: legacy.signingKey
        })
      } satisfies RememberedCredentialEnvelope);
    };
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
