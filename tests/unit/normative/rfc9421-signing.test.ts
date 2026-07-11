import { beforeAll, describe, expect, it, vi } from "vitest";

import {
  Rfc9421SigningMaterial,
  buildRfc9421SigningMaterial,
  signRfc9421Request,
  signRfc9421SigningMaterial
} from "../../../src/auth/rfc9421-signing";
import {
  importClientSigningJson,
  type ImportedSigningCredential
} from "../../../src/auth/client-signing-credential";

const PRIVATE_KEY_PEM = `-----BEGIN PRIVATE KEY-----
MC4CAQAwBQYDK2VwBCIEIAABAgMEBQYHCAkKCwwNDg8QERITFBUWFxgZGhscHR4f
-----END PRIVATE KEY-----
`;
const PUBLIC_KEY_SPKI_BASE64 =
  "MCowBQYDK2VwAyEAA6EHv/POEL4dcN0Y50vAmWfk1jCbpQ1fHdyGZBJVMbg=";
const NONCE = {
  bytes: Uint8Array.from(Array.from({ length: 16 }, (_, index) => index)),
  value: "AAECAwQFBgcICQoLDA0ODw"
};
const TIMESTAMPS = {
  created: 1_782_360_000,
  expires: 1_782_360_060
};
const BODY = `{"project":"project:test"}`;
let SIGNING_CREDENTIAL: ImportedSigningCredential;

beforeAll(async () => {
  SIGNING_CREDENTIAL = await importClientSigningJson(
    JSON.stringify({
      schema_id: "nmr.authority_bootstrap.client_signing.v1",
      profile: "dev",
      principal_ref: "principal:nmr-dev",
      credential_ref: "credential:nmr-dev-ed25519",
      algorithm: "ed25519",
      private_key_pkcs8_pem: PRIVATE_KEY_PEM,
      public_key_spki_der_b64: PUBLIC_KEY_SPKI_BASE64
    })
  );
});

describe("RFC 9421 signing", () => {
  it("builds the NMR profile signature base for content-bearing requests", async () => {
    const material = await buildRfc9421SigningMaterial({
      method: "PUT",
      url: "https://API.EXAMPLE.TEST:443/v1/jobs/018f-test?project_id=project%3Atest",
      credentialId: "credential:nmr-dev-ed25519",
      body: BODY,
      contentType: "application/json",
      optionalHeaders: {
        "if-none-match": "*"
      },
      nonce: NONCE,
      timestamps: TIMESTAMPS
    });

    expect(material.credentialId).toBe("credential:nmr-dev-ed25519");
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
      'sig-abc=("@method" "@authority" "@path" "@query" "content-type" "content-digest" "if-none-match");created=1782360000;expires=1782360060;nonce="AAECAwQFBgcICQoLDA0ODw";keyid="credential:nmr-dev-ed25519";tag="nmr-api-v1"'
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
        '"@signature-params": ("@method" "@authority" "@path" "@query" "content-type" "content-digest" "if-none-match");created=1782360000;expires=1782360060;nonce="AAECAwQFBgcICQoLDA0ODw";keyid="credential:nmr-dev-ed25519";tag="nmr-api-v1"'
      ].join("\n")
    );
  });

  it("signs deterministic request headers without exposing credential material", async () => {
    const signed = await signRfc9421Request({
      method: "PUT",
      url: "https://api.example.test/v1/jobs/018f-test?project_id=project%3Atest",
      credential: SIGNING_CREDENTIAL,
      body: BODY,
      contentType: "application/json",
      optionalHeaders: {
        "if-none-match": "*"
      },
      nonce: NONCE,
      timestamps: TIMESTAMPS
    });

    expect(signed.headers.Signature).toBe(
      "sig-abc=:E2/rYuYKY8CnCcx/0+kylvrNUfDNFYyyRdyObV1atuSI6mti3sPU0pvI/nR96dkvsn5Sa/gZMhFobHcxaS/9Aw==:"
    );
    expect(signed.body).toBe(BODY);
    expect("signatureBase" in signed).toBe(false);
    expect(JSON.stringify(signed)).not.toContain("00".repeat(32));
  });

  it("can sign already-built material so previews and signed headers match", async () => {
    const input = {
      method: "GET",
      url: "https://api.example.test/v1/jobs/job:preview",
      credentialId: "credential:nmr-dev-ed25519",
      nonce: NONCE,
      timestamps: TIMESTAMPS
    };
    const material = await buildRfc9421SigningMaterial(input);
    const signed = await signRfc9421SigningMaterial(SIGNING_CREDENTIAL, material);

    expect(material.signatureBase).toContain(material.signatureInputMember);
    expect(signed.headers["Signature-Input"]).toBe(material.signatureInputHeader);
    expect(signed.method).toBe(material.method);
    expect(signed.url).toBe(material.url);
    expect(material.nonce).toBe(NONCE.value);
    expect(signed.nonce).toBe(NONCE.value);
    expect(signed.created).toBe(TIMESTAMPS.created);
    expect("body" in signed).toBe(false);
  });

  it("rejects direct runtime construction", () => {
    const RuntimeMaterial = Rfc9421SigningMaterial as unknown as new (
      ...args: unknown[]
    ) => Rfc9421SigningMaterial;

    expect(() => new RuntimeMaterial({ arbitrary: true }, "forged body")).toThrow(
      "RFC 9421 signing material must be produced by buildRfc9421SigningMaterial."
    );
  });

  it("returns defensive copies of byte-array request bodies", async () => {
    const material = await buildRfc9421SigningMaterial({
      method: "POST",
      url: "https://api.example.test/v1/jobs",
      credentialId: "credential:nmr-dev-ed25519",
      body: new TextEncoder().encode(BODY),
      contentType: "application/json",
      nonce: NONCE,
      timestamps: TIMESTAMPS
    });

    const first = await signRfc9421SigningMaterial(SIGNING_CREDENTIAL, material);
    expect(first.body).toBeInstanceOf(Uint8Array);
    const firstBody = first.body as Uint8Array;
    firstBody[0] = 0;

    const second = await signRfc9421SigningMaterial(SIGNING_CREDENTIAL, material);
    expect(second.body).toEqual(new TextEncoder().encode(BODY));
    expect(second.body).not.toBe(first.body);
  });

  it("rejects structurally copied material at the signing wrapper boundary", async () => {
    const built = await buildRfc9421SigningMaterial({
      method: "GET",
      url: "https://api.example.test/v1/jobs/job:handcrafted",
      credentialId: "credential:nmr-dev-ed25519",
      nonce: NONCE,
      timestamps: TIMESTAMPS
    });
    const handcrafted = {
      ...built,
      coveredComponents: [...built.coveredComponents],
      headers: { ...built.headers },
      timestamps: { ...built.timestamps }
    } as unknown as Rfc9421SigningMaterial;

    expect(handcrafted).not.toBeInstanceOf(Rfc9421SigningMaterial);
    await expect(signRfc9421SigningMaterial(SIGNING_CREDENTIAL, handcrafted)).rejects.toThrow(
      "RFC 9421 signing material must be produced by buildRfc9421SigningMaterial."
    );
  });

  it("snapshots caller-owned inputs before digest awaits", async () => {
    let releaseDigest!: () => void;
    let digestStarted!: () => void;
    const digestGate = new Promise<void>((resolve) => {
      releaseDigest = resolve;
    });
    const digestStartedPromise = new Promise<void>((resolve) => {
      digestStarted = resolve;
    });
    const originalDigest = globalThis.crypto.subtle.digest.bind(
      globalThis.crypto.subtle
    );
    const digestSpy = vi
      .spyOn(globalThis.crypto.subtle, "digest")
      .mockImplementation(async (algorithm, data) => {
        digestStarted();
        await digestGate;
        return originalDigest(algorithm, data);
      });
    const body = new TextEncoder().encode(BODY);
    const optionalHeaders = { "if-none-match": "*" };
    const nonce = {
      bytes: new Uint8Array(NONCE.bytes),
      value: NONCE.value
    };
    const timestamps = { ...TIMESTAMPS };

    try {
      const materialPromise = buildRfc9421SigningMaterial({
        method: "PUT",
        url: "https://api.example.test/v1/jobs/job:snapshot",
        credentialId: "credential:nmr-dev-ed25519",
        body,
        contentType: "application/json",
        optionalHeaders,
        nonce,
        timestamps
      });
      await digestStartedPromise;

      body[0] = 0;
      optionalHeaders["if-none-match"] = "drifted";
      nonce.bytes[0] = 0;
      timestamps.created = 0;
      releaseDigest();

      const material = await materialPromise;
      expect(material.headers).toEqual({
        "Content-Type": "application/json",
        "Content-Digest": "sha-256=:F39tfKI/h3heYHS6ygjG6eaeOGgteIuhfz+PVYXvGJY=:",
        "If-None-Match": "*"
      });
      expect(material.nonce).toBe(NONCE.value);
      expect(material.timestamps).toEqual(TIMESTAMPS);
      expect(material.signatureBase).toContain('"if-none-match": *');
    } finally {
      releaseDigest();
      digestSpy.mockRestore();
    }
  });

  it("resists mutation after material construction", async () => {
    const material = await buildRfc9421SigningMaterial({
      method: "PUT",
      url: "https://api.example.test/v1/jobs/job:immutable",
      credentialId: "credential:nmr-dev-ed25519",
      body: BODY,
      contentType: "application/json",
      optionalHeaders: {
        "if-none-match": "*"
      },
      nonce: NONCE,
      timestamps: TIMESTAMPS
    });
    const signedBeforeMutation = await signRfc9421SigningMaterial(
      SIGNING_CREDENTIAL,
      material
    );

    expect(Object.isFrozen(material)).toBe(true);
    expect(Object.isFrozen(material.coveredComponents)).toBe(true);
    expect(Object.isFrozen(material.headers)).toBe(true);
    expect(Object.isFrozen(material.timestamps)).toBe(true);
    expect(() => {
      (material.coveredComponents as string[]).push("@query");
    }).toThrow();
    expect(() => {
      (material.headers as Record<string, string>)["If-None-Match"] = "etag";
    }).toThrow();
    expect(() => {
      (material as { nonce: string }).nonce = "drifted";
    }).toThrow();
    expect(() => {
      (material.timestamps as { created: number }).created = 0;
    }).toThrow();

    const signedAfterMutation = await signRfc9421SigningMaterial(
      SIGNING_CREDENTIAL,
      material
    );
    expect(signedAfterMutation).toEqual(signedBeforeMutation);
  });

  it("rejects signing keys that violate the imported credential invariant", async () => {
    const material = await buildRfc9421SigningMaterial({
      method: "GET",
      url: "https://api.example.test/v1/jobs/job:invalid-key",
      credentialId: "credential:nmr-dev-ed25519",
      nonce: NONCE,
      timestamps: TIMESTAMPS
    });
    const invalidKey = {
      type: "private",
      extractable: true,
      algorithm: { name: "Ed25519" },
      usages: ["sign"]
    } as unknown as CryptoKey;

    await expect(
      signRfc9421SigningMaterial(
        { ...SIGNING_CREDENTIAL, signingKey: invalidKey },
        material
      )
    ).rejects.toThrow(
      "RFC 9421 signing requires a non-extractable Ed25519 signing key."
    );
  });

  it("rejects credentials that do not match the signing material", async () => {
    const material = await buildRfc9421SigningMaterial({
      method: "GET",
      url: "https://api.example.test/v1/jobs/job:mismatched-credential",
      credentialId: "credential:other-ed25519",
      nonce: NONCE,
      timestamps: TIMESTAMPS
    });

    await expect(
      signRfc9421SigningMaterial(SIGNING_CREDENTIAL, material)
    ).rejects.toThrow(
      "RFC 9421 signing credential does not match the signing material credential id."
    );
  });

  it("builds the bodyless component profile for read requests", async () => {
    const material = await buildRfc9421SigningMaterial({
      method: "GET",
      url: "https://api.example.test/v1/jobs/job:abc",
      credentialId: "credential:nmr-dev-ed25519",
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

  it("preserves a valid API credential reference exactly in RFC serialization", async () => {
    const credentialId = "credential:Operator_KEY.v1-Ed25519";
    const material = await buildRfc9421SigningMaterial({
      method: "GET",
      url: "https://api.example.test/v1/jobs/job:abc",
      credentialId,
      nonce: NONCE,
      timestamps: TIMESTAMPS
    });

    expect(material.credentialId).toBe(credentialId);
    expect(material.signatureInputHeader).toContain(`keyid="${credentialId}"`);
    expect(material.signatureBase).toContain(`keyid="${credentialId}"`);
  });

  it("rejects targets and body headers outside the API request profile", async () => {
    await expect(
      buildRfc9421SigningMaterial({
        method: "GET",
        url: "http://api.example.test/v1/jobs/job:abc",
        credentialId: "credential:nmr-dev-ed25519",
        nonce: NONCE,
        timestamps: TIMESTAMPS
      })
    ).rejects.toThrow("RFC 9421 signed requests must use an https URL.");

    await expect(
      buildRfc9421SigningMaterial({
        method: "PUT",
        url: "https://api.example.test/v1/jobs/job%3Aabc",
        credentialId: "credential:nmr-dev-ed25519",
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
        credentialId: "credential:nmr-dev-ed25519",
        nonce: NONCE,
        timestamps: TIMESTAMPS
      })
    ).rejects.toThrow("Signed request path must not contain dot segments.");

    await expect(
      buildRfc9421SigningMaterial({
        method: "GET",
        url: "https://api.example.test/v1/jobs/%2e%2e/job:abc",
        credentialId: "credential:nmr-dev-ed25519",
        nonce: NONCE,
        timestamps: TIMESTAMPS
      })
    ).rejects.toThrow("Signed request path must be canonical unescaped ASCII.");

    await expect(
      buildRfc9421SigningMaterial({
        method: "GET",
        url: "https://api.example.test/v1\\..\\secret",
        credentialId: "credential:nmr-dev-ed25519",
        nonce: NONCE,
        timestamps: TIMESTAMPS
      })
    ).rejects.toThrow("Signed request path must be canonical unescaped ASCII.");

    await expect(
      buildRfc9421SigningMaterial({
        method: "GET",
        url: "https://api.example.test\\v1\\..\\secret",
        credentialId: "credential:nmr-dev-ed25519",
        nonce: NONCE,
        timestamps: TIMESTAMPS
      })
    ).rejects.toThrow("Signed request path must be canonical unescaped ASCII.");

    await expect(
      buildRfc9421SigningMaterial({
        method: "GET",
        url: "https://api.example.test/v1/jobs/job:abc#frag",
        credentialId: "credential:nmr-dev-ed25519",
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
        credentialId: "credential:nmr-dev-ed25519",
        nonce: NONCE,
        timestamps: TIMESTAMPS
      })
    ).rejects.toThrow("Signed request method must be an uppercase HTTP token.");

    await expect(
      buildRfc9421SigningMaterial({
        method: "GET",
        url: "https://api.example.test/v1/jobs/job:abc",
        credentialId: " credential:nmr-dev-ed25519 ",
        nonce: NONCE,
        timestamps: TIMESTAMPS
      })
    ).rejects.toThrow(
      "RFC 9421 credential id must be a valid API resource reference."
    );

    await expect(
      buildRfc9421SigningMaterial({
        method: "GET",
        url: "https://api.example.test/v1/jobs/job:abc",
        credentialId: "credential:nmr-dev-ed25519",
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
        credentialId: "credential:nmr-dev-ed25519",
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
