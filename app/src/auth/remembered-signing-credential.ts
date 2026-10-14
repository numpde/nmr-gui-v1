/**
 * Owns durable browser storage for API-scoped signing capabilities.
 *
 * IndexedDB receives only the non-extractable CryptoKey and public identity
 * metadata. The imported JSON and private-key encoding never cross this
 * boundary, so callers cannot accidentally make the exportable credential
 * document durable.
 */
import type { ImportedSigningCredential } from "./client-signing-credential";
import {
  isEd25519PublicKeyFingerprint,
  isNonExtractableEd25519SigningKey,
  type Ed25519PublicKeyFingerprint
} from "./ed25519-key";
import { hasExactKeys, isRecord } from "../protocol/object-shape";
import {
  matchesUserSigningIdentity,
  matchesSigningCredentialRef,
  type CredentialRef
} from "./user-signing-import-contract";

const DATABASE_NAME = "nmr-gui-v1";
const DATABASE_VERSION = 6;
const STORE_NAME = "remembered-signing-credentials";
const RECORD_KEY = "client-signing";
const RECORD_VERSION = 6;
const ENVELOPE_KEYS = Object.freeze([
  "key",
  "version",
  "revision",
  "credentials"
]);
const STORED_CREDENTIAL_KEYS = Object.freeze([
  "apiOrigin",
  "credentialId",
  "principalRef",
  "publicKeyFingerprint",
  "signingKey"
]);

type StoredSigningCredential = Readonly<{
  apiOrigin: string;
  credentialId: CredentialRef;
  principalRef: string;
  publicKeyFingerprint: Ed25519PublicKeyFingerprint;
  signingKey: CryptoKey;
}>;

type RememberedCredentialEnvelope = Readonly<{
  key: typeof RECORD_KEY;
  version: typeof RECORD_VERSION;
  revision: number;
  credentials: readonly StoredSigningCredential[];
}>;

export type RememberedSigningCredential = Readonly<{
  apiOrigin: string;
  credential: ImportedSigningCredential;
}>;

export type RememberedSigningCredentialSnapshot = Readonly<{
  revision: number;
  credentials: readonly RememberedSigningCredential[];
}>;

export type RememberedSigningCredentialIdentity = Readonly<{
  apiOrigin: string;
  credentialId: CredentialRef;
  publicKeyFingerprint: Ed25519PublicKeyFingerprint;
}>;

export type RememberedSigningCredentialChangeResult =
  | Readonly<{
      kind: "applied";
      snapshot: RememberedSigningCredentialSnapshot;
    }>
  | Readonly<{
      kind: "conflict";
      snapshot: RememberedSigningCredentialSnapshot;
    }>;

export type RememberedSigningCredentialStore = Readonly<{
  read: () => Promise<RememberedSigningCredentialSnapshot>;
  remember: (
    expectedRevision: number,
    credential: RememberedSigningCredential
  ) => Promise<RememberedSigningCredentialChangeResult>;
  remove: (
    expectedRevision: number,
    identity: RememberedSigningCredentialIdentity
  ) => Promise<RememberedSigningCredentialChangeResult>;
}>;

/** Browser implementation of the remembered credential collection. */
export const browserRememberedSigningCredentialStore:
  RememberedSigningCredentialStore = Object.freeze({
    read: readRememberedSigningCredential,
    remember: rememberSigningCredential,
    remove: removeRememberedSigningCredential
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

async function rememberSigningCredential(
  expectedRevision: number,
  credential: RememberedSigningCredential
): Promise<RememberedSigningCredentialChangeResult> {
  requireRevision("Expected remembered-credential revision", expectedRevision);
  const admitted = requireRememberedCredential(credential);
  return changeRememberedSigningCredentials(expectedRevision, (current) => {
    const identity = rememberedSigningCredentialIdentity(admitted);
    const retained = current.filter((item) =>
      !sameStoredSigningCredentialIdentity(item, identity)
    );
    return Object.freeze([...retained, storedCredential(admitted)]);
  });
}

async function removeRememberedSigningCredential(
  expectedRevision: number,
  identity: RememberedSigningCredentialIdentity
): Promise<RememberedSigningCredentialChangeResult> {
  requireRevision("Expected remembered-credential revision", expectedRevision);
  requireRememberedSigningCredentialIdentity(identity);
  return changeRememberedSigningCredentials(expectedRevision, (current) =>
    Object.freeze(current.filter((item) =>
      !sameStoredSigningCredentialIdentity(item, identity)
    ))
  );
}

async function changeRememberedSigningCredentials(
  expectedRevision: number,
  change: (
    current: readonly StoredSigningCredential[]
  ) => readonly StoredSigningCredential[]
): Promise<RememberedSigningCredentialChangeResult> {
  const database = await openDatabase();
  if (database === null) {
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
    const envelope: RememberedCredentialEnvelope = Object.freeze({
      key: RECORD_KEY,
      version: RECORD_VERSION,
      revision: current.revision + 1,
      credentials: change(currentEnvelope.credentials)
    });
    store.put(envelope);
    await completion;
    return Object.freeze({
      kind: "applied",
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
  if (!Array.isArray(value.credentials)) {
    throw new Error("The remembered signing credential envelope is invalid.");
  }
  const credentials = Object.freeze(
    value.credentials.map(requireStoredCredential)
  );
  requireDistinctStoredCredentials(credentials);
  return Object.freeze({
    key: RECORD_KEY,
    version: RECORD_VERSION,
    revision,
    credentials
  });
}

function snapshotFromEnvelope(
  envelope: RememberedCredentialEnvelope
): RememberedSigningCredentialSnapshot {
  return Object.freeze({
    revision: envelope.revision,
    credentials: Object.freeze(envelope.credentials.map(rememberedCredential))
  });
}

function emptySnapshot(): RememberedSigningCredentialSnapshot {
  return Object.freeze({ revision: 0, credentials: Object.freeze([]) });
}

export function rememberedSigningCredentialIdentity(
  remembered: RememberedSigningCredential
): RememberedSigningCredentialIdentity {
  return Object.freeze({
    apiOrigin: remembered.apiOrigin,
    credentialId: remembered.credential.credentialId,
    publicKeyFingerprint: remembered.credential.publicKeyFingerprint
  });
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

function requireRememberedSigningCredentialIdentity(
  identity: RememberedSigningCredentialIdentity
): void {
  if (
    !isHttpsOrigin(identity.apiOrigin) ||
    !matchesSigningCredentialRef(identity.credentialId) ||
    !isEd25519PublicKeyFingerprint(identity.publicKeyFingerprint)
  ) {
    throw invalidStoredCredential();
  }
}

function sameStoredSigningCredentialIdentity(
  credential: StoredSigningCredential,
  identity: RememberedSigningCredentialIdentity
): boolean {
  return credential.apiOrigin === identity.apiOrigin &&
    credential.credentialId === identity.credentialId &&
    credential.publicKeyFingerprint === identity.publicKeyFingerprint;
}

function requireDistinctStoredCredentials(
  credentials: readonly StoredSigningCredential[]
): void {
  const identities = new Set<string>();
  for (const credential of credentials) {
    const identity = [
      credential.apiOrigin,
      credential.credentialId,
      credential.publicKeyFingerprint
    ].join("\n");
    if (identities.has(identity)) {
      throw new Error("Remembered signing credential identities must be unique.");
    }
    identities.add(identity);
  }
}

function requireStoredCredential(value: unknown): StoredSigningCredential {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, STORED_CREDENTIAL_KEYS) ||
    typeof value.apiOrigin !== "string" ||
    !isHttpsOrigin(value.apiOrigin) ||
    !isEd25519PublicKeyFingerprint(value.publicKeyFingerprint) ||
    !isNonExtractableEd25519SigningKey(value.signingKey)
  ) {
    throw invalidStoredCredential();
  }
  const identity = {
    credentialRef: value.credentialId,
    principalRef: value.principalRef
  };
  if (!matchesUserSigningIdentity(identity)) {
    throw invalidStoredCredential();
  }
  return Object.freeze({
    apiOrigin: value.apiOrigin,
    credentialId: identity.credentialRef,
    principalRef: identity.principalRef,
    publicKeyFingerprint: value.publicKeyFingerprint,
    signingKey: value.signingKey
  });
}

function invalidStoredCredential(): Error {
  return new Error(
    "Only an HTTPS-scoped non-extractable Ed25519 signing credential can be remembered."
  );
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
  request.onupgradeneeded = () => migrateRememberedCredentials(request);
  return new Promise((resolve, reject) => {
    let settled = false;
    request.onsuccess = () => {
      if (settled) {
        request.result.close();
        return;
      }
      settled = true;
      request.result.onversionchange = () => request.result.close();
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

/** Merge saved capabilities without changing their API-owned identities or keys. */
function migrateRememberedCredentials(request: IDBOpenDBRequest): void {
  const database = request.result;
  const upgradeTransaction = request.transaction;
  if (upgradeTransaction === null) {
    throw new Error("Remembered credential migration transaction is unavailable.");
  }
  const transaction = upgradeTransaction;
  const destination = database.createObjectStore(STORE_NAME, { keyPath: "key" });
  const sources = ["remembered-v2-credentials", "remembered-credentials"]
    .filter(name => database.objectStoreNames.contains(name));
  const credentials: StoredSigningCredential[] = [];
  let revision = 0;
  function readNext(): void {
    const source = sources.shift();
    if (source === undefined) {
      destination.put({
        key: RECORD_KEY, version: RECORD_VERSION, revision, credentials
      });
      return;
    }
    const read = transaction.objectStore(source).get(RECORD_KEY);
    read.onerror = () => transaction.abort();
    read.onsuccess = () => {
      try {
        const envelope = migrationEnvelope(read.result, source);
        revision = Math.max(revision, envelope.revision);
        for (const credential of envelope.credentials) {
          const identity = rememberedSigningCredentialIdentity(rememberedCredential(credential));
          if (!credentials.some(saved => sameStoredSigningCredentialIdentity(saved, identity))) {
            credentials.push(credential);
          }
        }
        readNext();
      } catch {
        transaction.abort();
      }
    };
  }
  readNext();
}

function migrationEnvelope(value: unknown, source: string): RememberedCredentialEnvelope {
  if (!isRecord(value) || value.key !== RECORD_KEY ||
      (source === "remembered-v2-credentials" ? value.version !== 5 : value.version !== 3 && value.version !== 4)) {
    throw new Error("The earlier remembered signing credential envelope is invalid.");
  }
  if (value.version === 3) {
    if (!hasExactKeys(value, ["key", "version", "revision", "remembered"])) {
      throw new Error("The earlier remembered signing credential envelope is invalid.");
    }
    return requireEnvelope({ key: RECORD_KEY, version: RECORD_VERSION, revision: value.revision,
      credentials: value.remembered === null ? [] : [value.remembered] });
  }
  return requireEnvelope({ ...value, version: RECORD_VERSION });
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
