import type { NmrSignedRequestMethod } from "../../protocol/nmr-signed-request-method";
import type { ImportedSigningCredential } from "../../auth/client-signing-credential";
import {
  requireRfc9421SignedRequest,
  type Rfc9421SignedRequest
} from "../../auth/rfc9421-signing";
import { assertSignedRequestApiOrigin } from "../../api/signed-fetch-transport";

export type SignedRequestSigningCapabilities = Readonly<{
  buildSigningMaterial: (
    input: Parameters<typeof import("../../auth/rfc9421-signing").buildRfc9421SigningMaterial>[0]
  ) => ReturnType<typeof import("../../auth/rfc9421-signing").buildRfc9421SigningMaterial>;
  signSigningMaterial: (
    credential: Parameters<typeof import("../../auth/rfc9421-signing").signRfc9421SigningMaterial>[0],
    material: Parameters<typeof import("../../auth/rfc9421-signing").signRfc9421SigningMaterial>[1]
  ) => ReturnType<typeof import("../../auth/rfc9421-signing").signRfc9421SigningMaterial>;
}>;

export type SignedBodylessInput = Readonly<{
  credential: ImportedSigningCredential;
  url: string;
  expectedApiOrigin: string;
}>;

export type SignedJsonInput<
  Method extends "PATCH" | "POST" | "PUT"
> = Readonly<{
  credential: ImportedSigningCredential;
  method: Method;
  url: string;
  body: string;
  expectedApiOrigin: string;
}>;

export type SignedRequestPreparer = Readonly<{
  get: (input: SignedBodylessInput) => Promise<Rfc9421SignedRequest<"GET", undefined>>;
  delete: (input: SignedBodylessInput) => Promise<Rfc9421SignedRequest<"DELETE", undefined>>;
  put: (input: SignedBodylessInput) => Promise<Rfc9421SignedRequest<"PUT", undefined>>;
  post: (input: SignedBodylessInput) => Promise<Rfc9421SignedRequest<"POST", undefined>>;
  json: <Method extends "PATCH" | "POST" | "PUT">(
    input: SignedJsonInput<Method>
  ) => Promise<Rfc9421SignedRequest<Method, string>>;
}>;

async function prepareBodyless<Method extends "DELETE" | "GET" | "PUT" | "POST">(
  method: Method,
  input: SignedBodylessInput,
  capabilities: SignedRequestSigningCapabilities
): Promise<Rfc9421SignedRequest<Method, undefined>> {
  const material = await capabilities.buildSigningMaterial({
    method,
    url: input.url,
    credentialId: input.credential.credentialId
  });
  const signedRequest = requireSignedRequestCorrelation(
    await capabilities.signSigningMaterial(input.credential, material),
    { method, url: input.url, body: undefined }
  );
  assertSignedRequestApiOrigin(signedRequest.url, input.expectedApiOrigin);
  return signedRequest;
}

async function prepareJson<Method extends "PATCH" | "POST" | "PUT">(
  input: SignedJsonInput<Method>,
  capabilities: SignedRequestSigningCapabilities
): Promise<Rfc9421SignedRequest<Method, string>> {
  const material = await capabilities.buildSigningMaterial({
    method: input.method,
    url: input.url,
    credentialId: input.credential.credentialId,
    body: input.body,
    contentType: "application/json"
  });
  const signedRequest = requireSignedRequestCorrelation(
    await capabilities.signSigningMaterial(input.credential, material),
    { method: input.method, url: input.url, body: input.body }
  );
  assertSignedRequestApiOrigin(signedRequest.url, input.expectedApiOrigin);
  return signedRequest;
}

function requireSignedRequestCorrelation<
  Method extends NmrSignedRequestMethod,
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
  capabilities: SignedRequestSigningCapabilities
): SignedRequestPreparer {
  return Object.freeze({
    get: (input) => prepareBodyless("GET", input, capabilities),
    delete: (input) => prepareBodyless("DELETE", input, capabilities),
    put: (input) => prepareBodyless("PUT", input, capabilities),
    post: (input) => prepareBodyless("POST", input, capabilities),
    json: (input) => prepareJson(input, capabilities)
  });
}
