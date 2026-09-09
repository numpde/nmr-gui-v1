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
  type SignedRequestSigningCapabilities
} from "../../../src/features/workspace/signed-request-preparation";
import { CLIENT_SIGNING_JSON } from "../helpers/client-signing-credential";

let credential: ImportedSigningCredential;
const capabilities: SignedRequestSigningCapabilities = {
  buildSigningMaterial: buildRfc9421SigningMaterial,
  signSigningMaterial: signRfc9421SigningMaterial
};

beforeAll(async () => {
  credential = await importClientSigningJson(CLIENT_SIGNING_JSON);
});

describe("signed request preparation", () => {
  it("prepares bodyless requests without inventing JSON content", async () => {
    const preparer = createSignedRequestPreparer(capabilities);
    const get = await preparer.get({
      credential,
      url: "https://api.example.test/v1/jobs/job:one",
      expectedApiOrigin: "https://api.example.test"
    });
    const put = await preparer.put({
      credential,
      url: "https://api.example.test/v1/jobs/job:one/cancel",
      expectedApiOrigin: "https://api.example.test"
    });
    const deletion = await preparer.delete({
      credential,
      url: "https://api.example.test/v1/jobs/job:one",
      expectedApiOrigin: "https://api.example.test"
    });
    const post = await preparer.post({
      credential,
      url: "https://api.example.test/v1/uploads/upload:one/finalize",
      expectedApiOrigin: "https://api.example.test"
    });

    expect(get.method).toBe("GET");
    expect(get.body).toBeUndefined();
    expect(put.method).toBe("PUT");
    expect(put.body).toBeUndefined();
    expect(deletion.method).toBe("DELETE");
    expect(deletion.body).toBeUndefined();
    expect(Object.isFrozen(get)).toBe(true);
    expect(post.method).toBe("POST");
    expect(post.body).toBeUndefined();
    expect(post.headers["Content-Type"]).toBeUndefined();
    expect(post.headers["Content-Digest"]).toBeUndefined();
  });

  it("prepares JSON requests with the explicit method and body secrets", async () => {
    const body = JSON.stringify({ description: "updated" });
    const preparer = createSignedRequestPreparer(capabilities);
    const context = await preparer.json({
      method: "PATCH",
      credential,
      url: "https://api.example.test/v1/jobs/job:one",
      body,
      expectedApiOrigin: "https://api.example.test"
    });

    expect(context.method).toBe("PATCH");
    expect(context.body).toBe(body);
    expect(context.headers["Content-Type"]).toBe("application/json");
    expect(Object.isFrozen(context)).toBe(true);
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

    await expect(createSignedRequestPreparer(capabilities).get({
      credential,
      url: "https://other.example.test/v1/jobs/job:one",
      expectedApiOrigin: "https://api.example.test"
    })).rejects.toThrow();
  });
});
