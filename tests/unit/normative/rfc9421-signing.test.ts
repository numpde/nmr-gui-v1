import { describe, expect, it } from "vitest";

import {
  buildRfc9421SigningMaterial,
  signRfc9421Request,
  signRfc9421SigningMaterial
} from "../../../src/auth/rfc9421-signing";
import { parseRawPrivateSeedHex } from "../../../src/auth/private-seed";

const SEED = parseRawPrivateSeedHex(
  Array.from({ length: 32 }, (_, index) => index.toString(16).padStart(2, "0")).join(
    ""
  )
);
const NONCE = {
  bytes: Uint8Array.from(Array.from({ length: 16 }, (_, index) => index)),
  value: "AAECAwQFBgcICQoLDA0ODw"
};
const TIMESTAMPS = {
  created: 1_782_360_000,
  expires: 1_782_360_060
};
const BODY = `{"project":"project:test"}`;

describe("RFC 9421 signing", () => {
  it("builds the NMR profile signature base for content-bearing requests", async () => {
    const material = await buildRfc9421SigningMaterial({
      method: "PUT",
      url: "https://API.EXAMPLE.TEST:443/v1/jobs/018f-test?project_id=project%3Atest",
      keyId: "credential:test-ed25519",
      privateSeed: SEED,
      body: BODY,
      contentType: "application/json",
      optionalHeaders: {
        "if-none-match": "*"
      },
      nonce: NONCE,
      timestamps: TIMESTAMPS
    });

    expect(material.coveredComponents).toEqual([
      "@method",
      "@authority",
      "@path",
      "@query",
      "content-type",
      "content-digest",
      "if-none-match"
    ]);
    expect(material.headers).toEqual({
      "Content-Type": "application/json",
      "Content-Digest": "sha-256=:F39tfKI/h3heYHS6ygjG6eaeOGgteIuhfz+PVYXvGJY=:",
      "If-None-Match": "*"
    });
    expect(material.signatureInputHeader).toBe(
      'sig-abc=("@method" "@authority" "@path" "@query" "content-type" "content-digest" "if-none-match");created=1782360000;expires=1782360060;nonce="AAECAwQFBgcICQoLDA0ODw";keyid="credential:test-ed25519";tag="nmr-api-v1"'
    );
    expect(material.signatureBase).toBe(
      [
        '"@method": PUT',
        '"@authority": api.example.test',
        '"@path": /v1/jobs/018f-test',
        '"@query": ?project_id=project%3Atest',
        '"content-type": application/json',
        '"content-digest": sha-256=:F39tfKI/h3heYHS6ygjG6eaeOGgteIuhfz+PVYXvGJY=:',
        '"if-none-match": *',
        '"@signature-params": ("@method" "@authority" "@path" "@query" "content-type" "content-digest" "if-none-match");created=1782360000;expires=1782360060;nonce="AAECAwQFBgcICQoLDA0ODw";keyid="credential:test-ed25519";tag="nmr-api-v1"'
      ].join("\n")
    );
  });

  it("signs deterministic request headers without exposing the private seed", async () => {
    const signed = await signRfc9421Request({
      method: "PUT",
      url: "https://api.example.test/v1/jobs/018f-test?project_id=project%3Atest",
      keyId: "credential:test-ed25519",
      privateSeed: SEED,
      body: BODY,
      contentType: "application/json",
      optionalHeaders: {
        "if-none-match": "*"
      },
      nonce: NONCE,
      timestamps: TIMESTAMPS
    });

    expect(signed.headers.Signature).toBe(
      "sig-abc=:nK95h8QjkDfxHbsUeAwswqq6TI5drFp1OagvouDLUK9rhyN6dCOw/j5FHgXXa9rvU7PdvrzfbAHn8Wy632aPBA==:"
    );
    expect("signatureBase" in signed).toBe(false);
    expect(JSON.stringify(signed)).not.toContain(SEED.normalizedHex);
  });

  it("can sign already-built material so previews and signed headers match", async () => {
    const input = {
      method: "GET",
      url: "https://api.example.test/v1/jobs/job:preview",
      keyId: "credential:test-ed25519",
      privateSeed: SEED,
      nonce: NONCE,
      timestamps: TIMESTAMPS
    };
    const material = await buildRfc9421SigningMaterial(input);
    const signed = await signRfc9421SigningMaterial(SEED, material);

    expect(material.signatureBase).toContain(material.signatureInputMember);
    expect(signed.headers["Signature-Input"]).toBe(material.signatureInputHeader);
    expect(signed.method).toBe(material.method);
    expect(signed.url).toBe(material.url);
    expect(signed.nonce).toBe(NONCE.value);
    expect(signed.created).toBe(TIMESTAMPS.created);
  });

  it("builds the bodyless component profile for read requests", async () => {
    const material = await buildRfc9421SigningMaterial({
      method: "GET",
      url: "https://api.example.test/v1/jobs/job:abc",
      keyId: "credential:test-ed25519",
      privateSeed: SEED,
      nonce: NONCE,
      timestamps: TIMESTAMPS
    });

    expect(material.coveredComponents).toEqual([
      "@method",
      "@authority",
      "@path",
      "@query"
    ]);
    expect(material.headers).toEqual({});
    expect(material.signatureBase).toContain('"@query": ?\n');
  });

  it("rejects targets and body headers outside the API request profile", async () => {
    await expect(
      buildRfc9421SigningMaterial({
        method: "GET",
        url: "http://api.example.test/v1/jobs/job:abc",
        keyId: "credential:test-ed25519",
        privateSeed: SEED,
        nonce: NONCE,
        timestamps: TIMESTAMPS
      })
    ).rejects.toThrow("RFC 9421 signed requests must use an https URL.");

    await expect(
      buildRfc9421SigningMaterial({
        method: "PUT",
        url: "https://api.example.test/v1/jobs/job%3Aabc",
        keyId: "credential:test-ed25519",
        privateSeed: SEED,
        body: BODY,
        contentType: "application/json",
        nonce: NONCE,
        timestamps: TIMESTAMPS
      })
    ).rejects.toThrow("Signed request path must be canonical unescaped ASCII.");

    await expect(
      buildRfc9421SigningMaterial({
        method: "GET",
        url: "https://api.example.test/v1/jobs/../job:abc",
        keyId: "credential:test-ed25519",
        privateSeed: SEED,
        nonce: NONCE,
        timestamps: TIMESTAMPS
      })
    ).rejects.toThrow("Signed request path must not contain dot segments.");

    await expect(
      buildRfc9421SigningMaterial({
        method: "GET",
        url: "https://api.example.test/v1/jobs/%2e%2e/job:abc",
        keyId: "credential:test-ed25519",
        privateSeed: SEED,
        nonce: NONCE,
        timestamps: TIMESTAMPS
      })
    ).rejects.toThrow("Signed request path must be canonical unescaped ASCII.");

    await expect(
      buildRfc9421SigningMaterial({
        method: "GET",
        url: "https://api.example.test/v1\\..\\secret",
        keyId: "credential:test-ed25519",
        privateSeed: SEED,
        nonce: NONCE,
        timestamps: TIMESTAMPS
      })
    ).rejects.toThrow("Signed request path must be canonical unescaped ASCII.");

    await expect(
      buildRfc9421SigningMaterial({
        method: "GET",
        url: "https://api.example.test\\v1\\..\\secret",
        keyId: "credential:test-ed25519",
        privateSeed: SEED,
        nonce: NONCE,
        timestamps: TIMESTAMPS
      })
    ).rejects.toThrow("Signed request path must be canonical unescaped ASCII.");

    await expect(
      buildRfc9421SigningMaterial({
        method: "GET",
        url: "https://api.example.test/v1/jobs/job:abc#frag",
        keyId: "credential:test-ed25519",
        privateSeed: SEED,
        nonce: NONCE,
        timestamps: TIMESTAMPS
      })
    ).rejects.toThrow(
      "RFC 9421 signed requests must not include URL fragments."
    );
  });

  it("rejects caller-supplied signing metadata outside the API profile", async () => {
    await expect(
      buildRfc9421SigningMaterial({
        method: "get",
        url: "https://api.example.test/v1/jobs/job:abc",
        keyId: "credential:test-ed25519",
        privateSeed: SEED,
        nonce: NONCE,
        timestamps: TIMESTAMPS
      })
    ).rejects.toThrow("Signed request method must be an uppercase HTTP token.");

    await expect(
      buildRfc9421SigningMaterial({
        method: "GET",
        url: "https://api.example.test/v1/jobs/job:abc",
        keyId: " credential:test-ed25519 ",
        privateSeed: SEED,
        nonce: NONCE,
        timestamps: TIMESTAMPS
      })
    ).rejects.toThrow(
      "Credential key id must be non-empty printable text without surrounding whitespace."
    );

    await expect(
      buildRfc9421SigningMaterial({
        method: "GET",
        url: "https://api.example.test/v1/jobs/job:abc",
        keyId: "credential:test-ed25519",
        privateSeed: SEED,
        nonce: {
          bytes: Uint8Array.from(Array.from({ length: 16 }, () => 7)),
          value: NONCE.value
        },
        timestamps: TIMESTAMPS
      })
    ).rejects.toThrow("Request nonce bytes must match the encoded nonce value.");

    await expect(
      buildRfc9421SigningMaterial({
        method: "GET",
        url: "https://api.example.test/v1/jobs/job:abc",
        keyId: "credential:test-ed25519",
        privateSeed: SEED,
        nonce: NONCE,
        timestamps: {
          created: 10,
          expires: 311
        }
      })
    ).rejects.toThrow(
      "Signature timestamps must use a positive lifetime of at most 300 seconds."
    );
  });
});
