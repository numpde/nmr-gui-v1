import { base64Encode, base64UrlDecode, base64UrlEncode } from "./encoding";
import { signEd25519Bytes } from "./ed25519-key";
import type { ImportedSigningCredential } from "./client-signing-credential";
import { createRequestNonce } from "./nonce";
import { createSignatureTimestamps, type SignatureTimestamps } from "./timestamp";

const PROFILE_TAG = "nmr-api-v1";
const SIGNATURE_LABEL = "sig-abc";
const BASE_COMPONENTS = ["@method", "@authority", "@path", "@query"] as const;
const BODY_COMPONENTS = ["content-type", "content-digest"] as const;
const OPTIONAL_COMPONENTS = ["range", "if-match", "if-none-match"] as const;
const TOKEN_RE = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
const API_RESOURCE_REF_RE = /^[a-z][a-z0-9_]*:[A-Za-z0-9_.-]+$/;
const HEADER_NAME_RE = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
const URI_UNRESERVED = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~";
const URI_SUB_DELIMS = "!$&'()*+,;=";
const PATH_CHARACTERS = new Set(`${URI_UNRESERVED}${URI_SUB_DELIMS}:@/`);
const QUERY_CHARACTERS = new Set(`${URI_UNRESERVED}${URI_SUB_DELIMS}:@/?`);
const BUILDER_ONLY_ERROR =
  "RFC 9421 signing material must be produced by buildRfc9421SigningMaterial.";
const CONSTRUCTION_TOKEN = Symbol("Rfc9421SigningMaterial construction token");

export type SignableBody = string | Uint8Array;

export type Rfc9421OptionalHeaders = Readonly<
  Partial<Record<(typeof OPTIONAL_COMPONENTS)[number], string>>
>;

export type Rfc9421SigningInput = {
  method: string;
  url: string;
  credentialId: string;
  body?: SignableBody;
  contentType?: string;
  optionalHeaders?: Rfc9421OptionalHeaders;
  nonce?: ReadonlyRequestNonce;
  timestamps?: Readonly<SignatureTimestamps>;
};

export type Rfc9421RequestSigningInput = Omit<Rfc9421SigningInput, "credentialId"> & {
  credential: ImportedSigningCredential;
};

export type Rfc9421SignedRequest = {
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: SignableBody;
  coveredComponents: string[];
  nonce: string;
  created: number;
  expires: number;
};

type DerivedTarget = {
  authority: string;
  path: string;
  query: string;
};

type ReadonlyRequestNonce = {
  readonly bytes: Readonly<Uint8Array>;
  readonly value: string;
};

export class Rfc9421SigningMaterial {
  readonly method: string;
  readonly url: string;
  readonly credentialId: string;
  readonly coveredComponents: readonly string[];
  readonly signatureInputMember: string;
  readonly signatureInputHeader: string;
  readonly signatureBase: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly nonce: string;
  readonly timestamps: Readonly<SignatureTimestamps>;
  #body: SignableBody | undefined;

  private constructor(
    token: typeof CONSTRUCTION_TOKEN,
    preview: {
      method: string;
      url: string;
      credentialId: string;
      coveredComponents: string[];
      signatureInputMember: string;
      signatureInputHeader: string;
      signatureBase: string;
      headers: Record<string, string>;
      nonce: string;
      timestamps: SignatureTimestamps;
    },
    body: SignableBody | undefined
  ) {
    if (token !== CONSTRUCTION_TOKEN) {
      throw new Error(BUILDER_ONLY_ERROR);
    }
    this.method = preview.method;
    this.url = preview.url;
    this.credentialId = preview.credentialId;
    this.coveredComponents = Object.freeze([...preview.coveredComponents]);
    this.signatureInputMember = preview.signatureInputMember;
    this.signatureInputHeader = preview.signatureInputHeader;
    this.signatureBase = preview.signatureBase;
    this.headers = Object.freeze({ ...preview.headers });
    this.nonce = preview.nonce;
    this.timestamps = Object.freeze({ ...preview.timestamps });
    this.#body = body;
    Object.freeze(this);
  }

  static async build(
    input: Rfc9421SigningInput
  ): Promise<Rfc9421SigningMaterial> {
    const body =
      input.body === undefined || typeof input.body === "string"
        ? input.body
        : new Uint8Array(input.body);
    const contentType = input.contentType;
    const optionalHeaders =
      input.optionalHeaders === undefined ? undefined : { ...input.optionalHeaders };
    const nonceInput = input.nonce === undefined
      ? createRequestNonce()
      : {
          bytes: new Uint8Array(input.nonce.bytes),
          value: input.nonce.value
        };
    const timestampsInput = input.timestamps === undefined
      ? createSignatureTimestamps()
      : {
          created: input.timestamps.created,
          expires: input.timestamps.expires
        };
    const method = normalizeMethod(input.method);
    const target = deriveHttpsTarget(input.url);
    const credentialId = validateCredentialId(input.credentialId);
    const nonce = validateNonce(nonceInput);
    const timestamps = validateTimestamps(timestampsInput);
    const headers = await buildSignedHeaders(body, contentType, optionalHeaders);
    const coveredComponents = [
      ...BASE_COMPONENTS,
      ...(body === undefined ? [] : BODY_COMPONENTS),
      ...OPTIONAL_COMPONENTS.filter((name) => headers[toHeaderCase(name)] !== undefined)
    ];

    const signatureInputMember = serializeSignatureInputMember({
      coveredComponents,
      created: timestamps.created,
      expires: timestamps.expires,
      nonce,
      credentialId
    });
    const signatureInputHeader = `${SIGNATURE_LABEL}=${signatureInputMember}`;
    const signatureBase = buildSignatureBase({
      method,
      target,
      headers,
      coveredComponents,
      signatureInputMember
    });

    return new Rfc9421SigningMaterial(
      CONSTRUCTION_TOKEN,
      {
        method,
        url: input.url,
        credentialId,
        coveredComponents,
        signatureInputMember,
        signatureInputHeader,
        signatureBase,
        headers,
        nonce,
        timestamps
      },
      body
    );
  }

  async sign(
    credential: ImportedSigningCredential
  ): Promise<Rfc9421SignedRequest> {
    if (this.credentialId !== credential.credentialId) {
      throw new Error(
        "RFC 9421 signing credential does not match the signing material credential id."
      );
    }
    assertSigningKeyInvariant(credential.signingKey);
    const signature = await signEd25519Bytes(
      credential.signingKey,
      new TextEncoder().encode(this.signatureBase)
    );

    return {
      method: this.method,
      url: this.url,
      headers: {
        ...this.headers,
        "Signature-Input": this.signatureInputHeader,
        Signature: `${SIGNATURE_LABEL}=:${base64Encode(signature)}:`
      },
      ...(this.#body === undefined
        ? {}
        : {
            body:
              typeof this.#body === "string"
                ? this.#body
                : new Uint8Array(this.#body)
          }),
      coveredComponents: [...this.coveredComponents],
      nonce: this.nonce,
      created: this.timestamps.created,
      expires: this.timestamps.expires
    };
  }
}

export async function signRfc9421Request(
  input: Rfc9421RequestSigningInput
): Promise<Rfc9421SignedRequest> {
  const { credential, ...signingInput } = input;
  const material = await buildRfc9421SigningMaterial({
    ...signingInput,
    credentialId: credential.credentialId
  });
  return signRfc9421SigningMaterial(credential, material);
}

export async function signRfc9421SigningMaterial(
  credential: ImportedSigningCredential,
  material: Rfc9421SigningMaterial
): Promise<Rfc9421SignedRequest> {
  if (!(material instanceof Rfc9421SigningMaterial)) {
    throw new Error(BUILDER_ONLY_ERROR);
  }
  return material.sign(credential);
}

export async function buildRfc9421SigningMaterial(
  input: Rfc9421SigningInput
): Promise<Rfc9421SigningMaterial> {
  return Rfc9421SigningMaterial.build(input);
}

function validateCredentialId(credentialId: string): string {
  if (!API_RESOURCE_REF_RE.test(credentialId)) {
    throw new Error("RFC 9421 credential id must be a valid API resource reference.");
  }
  return credentialId;
}

async function buildSignedHeaders(
  body: SignableBody | undefined,
  contentType: string | undefined,
  optionalHeaders: Rfc9421OptionalHeaders | undefined
): Promise<Record<string, string>> {
  const headers: Record<string, string> = {};
  if (body !== undefined) {
    const normalizedContentType = contentType?.trim();
    if (!normalizedContentType) {
      throw new Error("Content-Type is required when signing a request body.");
    }
    headers["Content-Type"] = canonicalHeaderValue(normalizedContentType);
    headers["Content-Digest"] = await contentDigestHeader(body);
  }

  for (const name of OPTIONAL_COMPONENTS) {
    const value = optionalHeaders?.[name];
    if (value !== undefined) {
      headers[toHeaderCase(name)] = canonicalHeaderValue(value);
    }
  }
  return headers;
}

function buildSignatureBase(input: {
  method: string;
  target: DerivedTarget;
  headers: Record<string, string>;
  coveredComponents: string[];
  signatureInputMember: string;
}): string {
  const headerValues = Object.fromEntries(
    Object.entries(input.headers).map(([name, value]) => [name.toLowerCase(), value])
  );
  const derivedValues: Record<string, string> = {
    "@method": input.method,
    "@authority": input.target.authority,
    "@path": input.target.path,
    "@query": input.target.query
  };
  const lines = input.coveredComponents.map((component) => {
    const value = component.startsWith("@")
      ? derivedValues[component]
      : headerValues[component];
    if (value === undefined) {
      throw new Error(`Missing signed component: ${component}`);
    }
    return `"${component}": ${value}`;
  });
  lines.push(`"@signature-params": ${input.signatureInputMember}`);
  return lines.join("\n");
}

function serializeSignatureInputMember(input: {
  coveredComponents: string[];
  created: number;
  expires: number;
  nonce: string;
  credentialId: string;
}): string {
  const components = input.coveredComponents
    .map((component) => `"${component}"`)
    .join(" ");
  return `(${components});created=${input.created};expires=${input.expires};nonce=${serializeSfString(input.nonce)};keyid=${serializeSfString(input.credentialId)};tag=${serializeSfString(PROFILE_TAG)}`;
}

async function contentDigestHeader(body: SignableBody): Promise<string> {
  const bytes = typeof body === "string" ? new TextEncoder().encode(body) : body;
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return `sha-256=:${base64Encode(new Uint8Array(digest))}:`;
}

function deriveHttpsTarget(urlText: string): DerivedTarget {
  validateRawUrlPathText(urlText);
  const url = new URL(urlText);
  if (url.protocol !== "https:") {
    throw new Error("RFC 9421 signed requests must use an https URL.");
  }
  if (url.hash !== "") {
    throw new Error("RFC 9421 signed requests must not include URL fragments.");
  }

  const authority = deriveAuthority(url);
  const path = validatePath(url.pathname);
  const query = validateQuery(url.search.slice(1));
  return { authority, path, query: `?${query}` };
}

function deriveAuthority(url: URL): string {
  const host = url.hostname.toLowerCase();
  if (host === "" || host.includes("%")) {
    throw new Error("Signed request URL host is invalid.");
  }
  if (url.username !== "" || url.password !== "") {
    throw new Error("Signed request URL must not include credentials.");
  }
  if (url.port !== "" && url.port !== "443") {
    return `${host}:${url.port}`;
  }
  return host;
}

function normalizeMethod(method: string): string {
  if (!TOKEN_RE.test(method) || method !== method.toUpperCase()) {
    throw new Error("Signed request method must be an uppercase HTTP token.");
  }
  return method;
}

function validateNonce(nonce: ReadonlyRequestNonce): string {
  if (!/^[A-Za-z0-9_-]+$/.test(nonce.value) || nonce.value.includes("=")) {
    throw new Error("Request nonce must be unpadded base64url text.");
  }
  const decoded = base64UrlDecode(nonce.value);
  if (decoded.byteLength < 16 || base64UrlEncode(decoded) !== nonce.value) {
    throw new Error("Request nonce must encode at least 16 canonical bytes.");
  }
  if (
    nonce.bytes.byteLength !== decoded.byteLength ||
    nonce.bytes.some((byte, index) => byte !== decoded[index])
  ) {
    throw new Error("Request nonce bytes must match the encoded nonce value.");
  }
  return nonce.value;
}

function validateTimestamps(
  timestamps: Readonly<SignatureTimestamps>
): SignatureTimestamps {
  const { created, expires } = timestamps;
  if (!Number.isSafeInteger(created) || !Number.isSafeInteger(expires)) {
    throw new Error("Signature timestamps must be safe integer seconds.");
  }
  if (created < 0 || expires <= created || expires - created > 300) {
    throw new Error("Signature timestamps must use a positive lifetime of at most 300 seconds.");
  }
  return { created, expires };
}

function validateRawUrlPathText(urlText: string): void {
  if (urlText.includes("\\")) {
    throw new Error("Signed request path must be canonical unescaped ASCII.");
  }
  const schemeSeparator = urlText.indexOf("://");
  const authorityEndSearchStart = schemeSeparator === -1 ? 0 : schemeSeparator + 3;
  const pathStart = urlText.indexOf("/", authorityEndSearchStart);
  if (pathStart === -1) {
    return;
  }
  const pathEndCandidates = [urlText.indexOf("?", pathStart), urlText.indexOf("#", pathStart)]
    .filter((index) => index !== -1);
  const pathEnd = pathEndCandidates.length === 0
    ? urlText.length
    : Math.min(...pathEndCandidates);
  const rawPath = urlText.slice(pathStart, pathEnd);
  if (rawPath.includes("%") || rawPath.includes("//")) {
    throw new Error("Signed request path must be canonical unescaped ASCII.");
  }
  if (rawPath.split("/").some((segment) => segment === "." || segment === "..")) {
    throw new Error("Signed request path must not contain dot segments.");
  }
}

function validatePath(path: string): string {
  if (!path.startsWith("/")) {
    throw new Error("Signed request path is invalid.");
  }
  if (path.includes("%") || path.includes("//")) {
    throw new Error("Signed request path must be canonical unescaped ASCII.");
  }
  for (const segment of path.split("/")) {
    if (segment === "." || segment === "..") {
      throw new Error("Signed request path must not contain dot segments.");
    }
  }
  validateAsciiUriText(path, PATH_CHARACTERS, "path");
  return path;
}

function validateQuery(query: string): string {
  validateAsciiUriText(query, QUERY_CHARACTERS, "query");
  return query;
}

function validateAsciiUriText(
  value: string,
  allowed: Set<string>,
  label: string
): void {
  for (let index = 0; index < value.length; index += 1) {
    const character = value[index];
    if (character === undefined) {
      throw new Error(`Signed request ${label} contains unsupported characters.`);
    }
    if (character === "%") {
      if (!/^[0-9A-Fa-f]{2}$/.test(value.slice(index + 1, index + 3))) {
        throw new Error(`Signed request ${label} contains malformed percent encoding.`);
      }
      index += 2;
      continue;
    }
    if (!allowed.has(character)) {
      throw new Error(`Signed request ${label} contains unsupported characters.`);
    }
  }
}

function canonicalHeaderValue(value: string): string {
  const trimmed = value.trim();
  if (trimmed === "") {
    throw new Error("Signed header values must not be empty.");
  }
  for (const character of trimmed) {
    const codePoint = character.codePointAt(0);
    if (
      codePoint === undefined ||
      (codePoint < 0x20 && codePoint !== 0x09) ||
      codePoint === 0x7f ||
      codePoint >= 0x80
    ) {
      throw new Error("Signed header values must be printable ASCII.");
    }
  }
  return trimmed;
}

function serializeSfString(value: string): string {
  return `"${value.replaceAll("\\", "\\\\").replaceAll("\"", "\\\"")}"`;
}

function assertSigningKeyInvariant(key: CryptoKey): void {
  if (
    typeof key !== "object" ||
    key === null ||
    key.type !== "private" ||
    key.extractable !== false ||
    key.algorithm?.name !== "Ed25519" ||
    !Array.isArray(key.usages) ||
    key.usages.length !== 1 ||
    key.usages[0] !== "sign"
  ) {
    throw new Error(
      "RFC 9421 signing requires a non-extractable Ed25519 signing key."
    );
  }
}

function toHeaderCase(name: string): string {
  if (!HEADER_NAME_RE.test(name)) {
    throw new Error("Signed header name is invalid.");
  }
  return name
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("-");
}
