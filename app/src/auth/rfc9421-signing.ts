import { base64Encode } from "./encoding";
import {
  isNonExtractableEd25519SigningKey,
  signEd25519Bytes
} from "./ed25519-key";
import type { ImportedSigningCredential } from "./client-signing-credential";
import {
  createRequestNonce,
  requireRequestNonce,
  type RequestNonce
} from "./nonce";
import {
  createSignatureTimestamps,
  requireSignatureTimestamps,
  type SignatureTimestamps
} from "./timestamp";
import {
  requireNmrSignedRequestMethod,
  type NmrSignedRequestMethod
} from "../protocol/nmr-signed-request-method";
import { rootContract } from "../generated/nmr-api/root-contract";

const SIGNATURE_PROFILE = rootContract.signatureProfile;
const PROFILE_TAG = SIGNATURE_PROFILE.profile_tag;
const CREDENTIAL_ID_PATTERN = new RegExp(SIGNATURE_PROFILE.keyid.pattern, "u");
const MAXIMUM_CREDENTIAL_ID_CHARACTERS =
  SIGNATURE_PROFILE.keyid.maximum_characters;
const SIGNATURE_LABEL = "sig-abc";
const URI_UNRESERVED = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~";
const URI_SUB_DELIMS = "!$&'()*+,;=";
const PATH_CHARACTERS = new Set(`${URI_UNRESERVED}${URI_SUB_DELIMS}:@/`);
const QUERY_CHARACTERS = new Set(`${URI_UNRESERVED}${URI_SUB_DELIMS}:@/?`);
const BUILDER_ONLY_ERROR =
  "RFC 9421 signing material must be produced by buildRfc9421SigningMaterial.";
const SIGNER_ONLY_ERROR =
  "RFC 9421 signed requests must be produced by signRfc9421SigningMaterial.";
const CONSTRUCTION_TOKEN = Symbol("Rfc9421SigningMaterial construction token");
const SIGNED_REQUEST_CONSTRUCTION_TOKEN = Symbol(
  "Rfc9421SignedRequest construction token"
);
const SIGNED_REQUEST_TYPE_BRAND: unique symbol = Symbol(
  "Rfc9421SignedRequest type brand"
);
const SIGNED_REQUESTS = new WeakSet<object>();

type Rfc9421SigningInput<
  Method extends NmrSignedRequestMethod,
  Body extends string | undefined
> = Readonly<{
  method: Method;
  url: string;
  credentialId: string;
  body?: Body;
  contentType?: string;
  nonce?: RequestNonce;
  timestamps?: Readonly<SignatureTimestamps>;
}>;

type DerivedTarget = {
  authority: string;
  path: string;
  query: string;
};

class Rfc9421SigningMaterial<
  Method extends NmrSignedRequestMethod = NmrSignedRequestMethod,
  Body extends string | undefined = string | undefined
> {
  readonly method: Method;
  readonly url: string;
  readonly credentialId: string;
  readonly coveredComponents: readonly string[];
  readonly signatureInputMember: string;
  readonly signatureInputHeader: string;
  readonly signatureBase: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly nonce: string;
  readonly timestamps: Readonly<SignatureTimestamps>;
  #body: Body;

  private constructor(
    token: typeof CONSTRUCTION_TOKEN,
    preview: {
      method: Method;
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
    body: Body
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

  static async build<
    Method extends NmrSignedRequestMethod,
    Body extends string | undefined = undefined
  >(
    input: Rfc9421SigningInput<Method, Body>
  ): Promise<Rfc9421SigningMaterial<Method, Body>> {
    const url = input.url;
    const body = input.body as Body;
    const contentType = input.contentType;
    const nonceInput = input.nonce ?? createRequestNonce();
    const providedTimestamps = input.timestamps === undefined
      ? undefined
      : {
          created: input.timestamps.created,
          expires: input.timestamps.expires
        };
    const method = requireNmrSignedRequestMethod(input.method) as Method;
    const target = deriveHttpsTarget(url);
    const credentialId = validateCredentialId(input.credentialId);
    const nonce = requireRequestNonce(nonceInput);
    const headers = await buildSignedHeaders(body, contentType);
    // Digesting can be asynchronous; start the default validity window only
    // after request content is ready to enter the signature base.
    const timestamps = providedTimestamps === undefined
      ? createSignatureTimestamps()
      : requireSignatureTimestamps(providedTimestamps);
    const coveredComponents = [...(
      body === undefined
        ? SIGNATURE_PROFILE.bodyless_covered_components
        : SIGNATURE_PROFILE.body_covered_components
    )];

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

    return new Rfc9421SigningMaterial<Method, Body>(
      CONSTRUCTION_TOKEN,
      {
        method,
        url,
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
  ): Promise<Rfc9421SignedRequest<Method, Body>> {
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

    return createRfc9421SignedRequest(
      SIGNED_REQUEST_CONSTRUCTION_TOKEN,
      {
        method: this.method,
        url: this.url,
        headers: {
          ...this.headers,
          "Signature-Input": this.signatureInputHeader,
          Signature: `${SIGNATURE_LABEL}=:${base64Encode(signature)}:`
        },
        coveredComponents: [...this.coveredComponents],
        nonce: this.nonce,
        created: this.timestamps.created,
        expires: this.timestamps.expires
      },
      this.#body
    );
  }
}

/** Immutable proof that one exact request envelope was produced by the signer. */
export type Rfc9421SignedRequest<
  Method extends NmrSignedRequestMethod = NmrSignedRequestMethod,
  Body extends string | undefined = string | undefined
> = Readonly<{
  [SIGNED_REQUEST_TYPE_BRAND]: true;
  method: Method;
  url: string;
  headers: Readonly<Record<string, string>>;
  body: Body;
  coveredComponents: readonly string[];
  nonce: string;
  created: number;
  expires: number;
}>;

class SignerProducedRequest<
  Method extends NmrSignedRequestMethod,
  Body extends string | undefined
> implements Rfc9421SignedRequest<Method, Body> {
  declare readonly [SIGNED_REQUEST_TYPE_BRAND]: true;
  readonly method: Method;
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  declare readonly body: Body;
  readonly coveredComponents: readonly string[];
  readonly nonce: string;
  readonly created: number;
  readonly expires: number;

  constructor(
    token: typeof SIGNED_REQUEST_CONSTRUCTION_TOKEN,
    evidence: {
      method: Method;
      url: string;
      headers: Record<string, string>;
      coveredComponents: string[];
      nonce: string;
      created: number;
      expires: number;
    },
    body: Body
  ) {
    if (token !== SIGNED_REQUEST_CONSTRUCTION_TOKEN) {
      throw new Error(SIGNER_ONLY_ERROR);
    }
    Object.defineProperty(this, SIGNED_REQUEST_TYPE_BRAND, {
      value: true,
      enumerable: false,
      writable: false,
      configurable: false
    });
    this.method = evidence.method;
    this.url = evidence.url;
    this.headers = Object.freeze({ ...evidence.headers });
    if (body !== undefined) {
      Object.defineProperty(this, "body", {
        value: body,
        enumerable: true,
        writable: false,
        configurable: false
      });
    }
    this.coveredComponents = Object.freeze([...evidence.coveredComponents]);
    this.nonce = evidence.nonce;
    this.created = evidence.created;
    this.expires = evidence.expires;
    SIGNED_REQUESTS.add(this);
    Object.freeze(this);
  }
}

function createRfc9421SignedRequest<
  Method extends NmrSignedRequestMethod,
  Body extends string | undefined
>(
  token: typeof SIGNED_REQUEST_CONSTRUCTION_TOKEN,
  evidence: {
    method: Method;
    url: string;
    headers: Record<string, string>;
    coveredComponents: string[];
    nonce: string;
    created: number;
    expires: number;
  },
  body: Body
): Rfc9421SignedRequest<Method, Body> {
  return new SignerProducedRequest(token, evidence, body);
}

/** Reject values that do not carry the signer's runtime construction authority. */
export function requireRfc9421SignedRequest(
  value: unknown
): Rfc9421SignedRequest {
  if (
    typeof value !== "object" ||
    value === null ||
    !SIGNED_REQUESTS.has(value)
  ) {
    throw new Error(SIGNER_ONLY_ERROR);
  }
  return value as Rfc9421SignedRequest;
}

export async function signRfc9421SigningMaterial<
  Method extends NmrSignedRequestMethod,
  Body extends string | undefined
>(
  credential: ImportedSigningCredential,
  material: Rfc9421SigningMaterial<Method, Body>
): Promise<Rfc9421SignedRequest<Method, Body>> {
  if (!(material instanceof Rfc9421SigningMaterial)) {
    throw new Error(BUILDER_ONLY_ERROR);
  }
  return material.sign(credential);
}

export async function buildRfc9421SigningMaterial<
  Method extends NmrSignedRequestMethod,
  Body extends string | undefined = undefined
>(
  input: Rfc9421SigningInput<Method, Body>
): Promise<Rfc9421SigningMaterial<Method, Body>> {
  return Rfc9421SigningMaterial.build(input);
}

function validateCredentialId(credentialId: string): string {
  if (
    credentialId.length > MAXIMUM_CREDENTIAL_ID_CHARACTERS ||
    !CREDENTIAL_ID_PATTERN.test(credentialId)
  ) {
    throw new Error(
      `RFC 9421 credential id must match the API credential-reference pattern and contain at most ${MAXIMUM_CREDENTIAL_ID_CHARACTERS} characters.`
    );
  }
  assertSfStringValue(credentialId);
  return credentialId;
}

async function buildSignedHeaders(
  body: string | undefined,
  contentType: string | undefined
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
  return headers;
}

function buildSignatureBase(input: {
  method: NmrSignedRequestMethod;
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

async function contentDigestHeader(body: string): Promise<string> {
  const bytes = new TextEncoder().encode(body);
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
  assertSfStringValue(value);
  return `"${value.replaceAll("\\", "\\\\").replaceAll("\"", "\\\"")}"`;
}

function assertSfStringValue(value: string): void {
  for (const character of value) {
    const codePoint = character.codePointAt(0);
    if (codePoint === undefined || codePoint < 0x20 || codePoint > 0x7e) {
      throw new Error(
        "RFC 9421 string values must contain only printable ASCII."
      );
    }
  }
}

function assertSigningKeyInvariant(key: CryptoKey): void {
  if (!isNonExtractableEd25519SigningKey(key)) {
    throw new Error(
      "RFC 9421 signing requires a non-extractable Ed25519 signing key."
    );
  }
}
