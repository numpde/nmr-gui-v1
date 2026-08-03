import { beforeAll, describe, expect, it } from "vitest";

import {
  importClientSigningJson,
  type ImportedSigningCredential
} from "../../../src/auth/client-signing-credential";
import {
  buildRfc9421SigningMaterial,
  signRfc9421SigningMaterial
} from "../../../src/auth/rfc9421-signing";
import {
  createSignedRequestPreparer,
  type SignedRequestPreparationPorts
} from "../../../src/features/workspace/signed-request-preparation";
import { CLIENT_SIGNING_JSON } from "../helpers/client-signing-credential";

let credential: ImportedSigningCredential;
const ports: SignedRequestPreparationPorts = {
  buildSigningMaterial: buildRfc9421SigningMaterial,
  signSigningMaterial: signRfc9421SigningMaterial
};

beforeAll(async () => {
  credential = await importClientSigningJson(CLIENT_SIGNING_JSON);
});

describe("signed request preparation", () => {
  it("prepares frozen bodyless GET and PUT contexts with exact methods", async () => {
    const preparer = createSignedRequestPreparer(ports);
    const get = await preparer.get({
      credential,
      url: "https://api.example.test/v1/jobs/job:one",
      expectedApiOrigin: "https://api.example.test",
      scopeSecrets: ["project:alpha"]
    });
    const put = await preparer.put({
      credential,
      url: "https://api.example.test/v1/jobs/job:one/cancel",
      expectedApiOrigin: "https://api.example.test"
    });

    expect(get.signedRequest.method).toBe("GET");
    expect(get.signedRequest.body).toBeUndefined();
    expect(put.signedRequest.method).toBe("PUT");
    expect(put.signedRequest.body).toBeUndefined();
    expect(get.renderSecrets).toEqual([credential.credentialId, "project:alpha"]);
    expect(Object.isFrozen(get)).toBe(true);
    expect(Object.isFrozen(get.renderSecrets)).toBe(true);
    expect(Object.keys(preparer)).toEqual(["get", "put", "json"]);
  });

  it("prepares JSON requests with the explicit method and body secrets", async () => {
    const body = JSON.stringify({ description: "updated" });
    const preparer = createSignedRequestPreparer(ports);
    const context = await preparer.json({
      method: "PATCH",
      credential,
      url: "https://api.example.test/v1/jobs/job:one",
      body,
      expectedApiOrigin: "https://api.example.test",
      scopeSecrets: ["job:one"]
    });

    expect(context.signedRequest.method).toBe("PATCH");
    expect(context.signedRequest.body).toBe(body);
    expect(context.signedRequest.headers["Content-Type"]).toBe("application/json");
    expect(context.renderSecrets).toEqual([credential.credentialId, "job:one", body]);
    expect(Object.isFrozen(context.signedRequest)).toBe(true);
  });

  it("rejects signed method, URL, and API-origin drift", async () => {
    const preparer = createSignedRequestPreparer({
      buildSigningMaterial: (input) => buildRfc9421SigningMaterial({
        ...input,
        url: input.url.replace("/v1/jobs", "/v1/projects")
      }),
      signSigningMaterial: signRfc9421SigningMaterial
    });

    await expect(preparer.get({
      credential,
      url: "https://api.example.test/v1/jobs/job:one",
      expectedApiOrigin: "https://api.example.test"
    })).rejects.toThrow("changed its method, URL, or body");

    await expect(createSignedRequestPreparer(ports).get({
      credential,
      url: "https://other.example.test/v1/jobs/job:one",
      expectedApiOrigin: "https://api.example.test"
    })).rejects.toThrow();
  });
});
