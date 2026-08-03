import type { ImportedSigningCredential } from "../../auth/client-signing-credential";
import {
  requireRfc9421SignedRequest,
  type Rfc9421SignedRequest
} from "../../auth/rfc9421-signing";
import { assertSignedRequestApiOrigin } from "../../api/signed-fetch-transport";
import type { WorkspacePorts } from "./workspace-ports";

export type SignedRequestPreparationPorts = Readonly<{
  buildSigningMaterial: WorkspacePorts["buildSigningMaterial"];
  signSigningMaterial: WorkspacePorts["signSigningMaterial"];
}>;

export type SignedBodylessContext<
  Method extends "GET" | "PUT"
> = Readonly<{
  signedRequest: Rfc9421SignedRequest<Method, undefined>;
  renderSecrets: readonly string[];
}>;

export type SignedJsonContext<
  Method extends "PATCH" | "POST" | "PUT"
> = Readonly<{
  signedRequest: Rfc9421SignedRequest<Method, string>;
  renderSecrets: readonly string[];
}>;

export type SignedBodylessInput = Readonly<{
  credential: ImportedSigningCredential;
  url: string;
  expectedApiOrigin: string;
  scopeSecrets?: readonly string[];
}>;

export type SignedJsonInput<
  Method extends "PATCH" | "POST" | "PUT"
> = Readonly<{
  credential: ImportedSigningCredential;
  method: Method;
  url: string;
  body: string;
  expectedApiOrigin: string;
  scopeSecrets?: readonly string[];
}>;

export type SignedRequestPreparer = Readonly<{
  get: (input: SignedBodylessInput) => Promise<SignedBodylessContext<"GET">>;
  put: (input: SignedBodylessInput) => Promise<SignedBodylessContext<"PUT">>;
  json: <Method extends "PATCH" | "POST" | "PUT">(
    input: SignedJsonInput<Method>
  ) => Promise<SignedJsonContext<Method>>;
}>;

function freeze<T extends object>(value: T): Readonly<T> {
  return Object.freeze(value);
}

async function prepareBodyless<Method extends "GET" | "PUT">(
  method: Method,
  input: SignedBodylessInput,
  ports: SignedRequestPreparationPorts
): Promise<SignedBodylessContext<Method>> {
  const material = await ports.buildSigningMaterial({
    method,
    url: input.url,
    credentialId: input.credential.credentialId
  });
  const signedRequest = requireSignedRequestCorrelation(
    await ports.signSigningMaterial(input.credential, material),
    { method, url: input.url, body: undefined }
  );
  assertSignedRequestApiOrigin(signedRequest.url, input.expectedApiOrigin);
  return freeze({
    signedRequest,
    renderSecrets: freeze([
      input.credential.credentialId,
      ...(input.scopeSecrets ?? [])
    ])
  });
}

async function prepareJson<Method extends "PATCH" | "POST" | "PUT">(
  input: SignedJsonInput<Method>,
  ports: SignedRequestPreparationPorts
): Promise<SignedJsonContext<Method>> {
  const material = await ports.buildSigningMaterial({
    method: input.method,
    url: input.url,
    credentialId: input.credential.credentialId,
    body: input.body,
    contentType: "application/json"
  });
  const signedRequest = requireSignedRequestCorrelation(
    await ports.signSigningMaterial(input.credential, material),
    { method: input.method, url: input.url, body: input.body }
  );
  assertSignedRequestApiOrigin(signedRequest.url, input.expectedApiOrigin);
  return freeze({
    signedRequest,
    renderSecrets: freeze([
      input.credential.credentialId,
      ...(input.scopeSecrets ?? []),
      input.body
    ])
  });
}

function requireSignedRequestCorrelation<
  Method extends "GET" | "PATCH" | "POST" | "PUT",
  Body extends string | undefined
>(
  value: Rfc9421SignedRequest,
  expected: Readonly<{ method: Method; url: string; body: Body }>
): Rfc9421SignedRequest<Method, Body> {
  const signedRequest = requireRfc9421SignedRequest(value);
  if (
    signedRequest.method !== expected.method ||
    signedRequest.url !== expected.url ||
    signedRequest.body !== expected.body
  ) {
    throw new Error(
      `Signed ${expected.method} request changed its method, URL, or body.`
    );
  }
  return signedRequest as Rfc9421SignedRequest<Method, Body>;
}

export function createSignedRequestPreparer(
  ports: SignedRequestPreparationPorts
): SignedRequestPreparer {
  return Object.freeze({
    get: (input) => prepareBodyless("GET", input, ports),
    put: (input) => prepareBodyless("PUT", input, ports),
    json: (input) => prepareJson(input, ports)
  });
}

