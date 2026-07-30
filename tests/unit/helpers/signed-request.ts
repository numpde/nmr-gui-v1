import {
  buildRfc9421SigningMaterial,
  signRfc9421SigningMaterial
} from "../../../src/auth/rfc9421-signing";
import { importClientSigningJson } from "../../../src/auth/client-signing-credential";
import type {
  SignedGetRequest,
  SignedPatchRequest,
  SignedPostRequest,
  SignedBodylessPutRequest,
  SignedJsonPutRequest
} from "../../../src/api/signed-fetch-transport";

import { CLIENT_SIGNING_JSON } from "./client-signing-credential";

const credential = importClientSigningJson(CLIENT_SIGNING_JSON);

type TestTransportContext = Readonly<{
  expectedApiOrigin?: string;
  signal?: AbortSignal;
}>;
type TestBodyRequestContext = TestTransportContext & Readonly<{
  contentType?: string;
}>;

function transportContext(
  context: TestTransportContext
): Pick<SignedGetRequest, "expectedApiOrigin" | "signal"> {
  return {
    expectedApiOrigin: context.expectedApiOrigin ?? "https://api.example.test",
    signal: context.signal ?? new AbortController().signal
  };
}

export async function signedTestGet(
  url: string,
  context: TestTransportContext = {}
): Promise<SignedGetRequest> {
  const signingCredential = await credential;
  const material = await buildRfc9421SigningMaterial({
    method: "GET",
    url,
    credentialId: signingCredential.credentialId
  });
  return {
    signedRequest: await signRfc9421SigningMaterial(signingCredential, material),
    ...transportContext(context)
  };
}

export async function signedTestPut(
  url: string,
  context: TestTransportContext = {}
): Promise<SignedBodylessPutRequest> {
  const signingCredential = await credential;
  const material = await buildRfc9421SigningMaterial({
    method: "PUT",
    url,
    credentialId: signingCredential.credentialId
  });
  return {
    signedRequest: await signRfc9421SigningMaterial(signingCredential, material),
    ...transportContext(context)
  };
}

export async function signedTestPutWithBody(
  url: string,
  body: string,
  context: TestBodyRequestContext = {}
): Promise<SignedJsonPutRequest> {
  const signingCredential = await credential;
  const material = await buildRfc9421SigningMaterial({
    method: "PUT",
    url,
    credentialId: signingCredential.credentialId,
    body,
    contentType: context.contentType ?? "application/json"
  });
  return {
    signedRequest: await signRfc9421SigningMaterial(signingCredential, material),
    ...transportContext(context)
  };
}

export async function signedTestPost(
  url: string,
  body: string,
  context: TestBodyRequestContext = {}
): Promise<SignedPostRequest> {
  const signingCredential = await credential;
  const material = await buildRfc9421SigningMaterial({
    method: "POST",
    url,
    credentialId: signingCredential.credentialId,
    body,
    contentType: context.contentType ?? "application/json"
  });
  return {
    signedRequest: await signRfc9421SigningMaterial(signingCredential, material),
    ...transportContext(context)
  };
}

export async function signedTestPatch(
  url: string,
  body: string,
  context: TestBodyRequestContext = {}
): Promise<SignedPatchRequest> {
  const signingCredential = await credential;
  const material = await buildRfc9421SigningMaterial({
    method: "PATCH",
    url,
    credentialId: signingCredential.credentialId,
    body,
    contentType: context.contentType ?? "application/json"
  });
  return {
    signedRequest: await signRfc9421SigningMaterial(signingCredential, material),
    ...transportContext(context)
  };
}
