import { beforeAll, describe, expect, it, vi } from "vitest";

import {
  buildRfc9421SigningMaterial,
  signRfc9421SigningMaterial
} from "../../../src/auth/rfc9421-signing";
import {
  importClientSigningJson,
  type ImportedSigningCredential
} from "../../../src/auth/client-signing-credential";
import { CLIENT_SIGNING_JSON } from "../helpers/client-signing-credential";
import { requireRequestNonce } from "../../../src/auth/nonce";
const NONCE = requireRequestNonce("AAECAwQFBgcICQoLDA0ODw");
const TIMESTAMPS = {
  created: 1_782_360_000,
  expires: 1_782_360_060
};
const BODY = `{"project":"project:test"}`;
let SIGNING_CREDENTIAL: ImportedSigningCredential;
type SigningMaterial = Awaited<
  ReturnType<typeof buildRfc9421SigningMaterial>
>;

beforeAll(async () => {
  SIGNING_CREDENTIAL = await importClientSigningJson(
    CLIENT_SIGNING_JSON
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

    const signed = await signRfc9421SigningMaterial(
      SIGNING_CREDENTIAL,
      material
    );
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
    expect(material.nonce).toBe(NONCE);
    expect(signed.nonce).toBe(NONCE);
    expect(signed.created).toBe(TIMESTAMPS.created);
    expect("body" in signed).toBe(false);
  });

  it("rejects direct runtime construction through a built value", async () => {
    const built = await buildRfc9421SigningMaterial({
      method: "GET",
      url: "https://api.example.test/v1/jobs/job:constructor",
      credentialId: "credential:nmr-dev-ed25519",
      nonce: NONCE,
      timestamps: TIMESTAMPS
    });
    const RuntimeMaterial = built.constructor as new (
      ...args: unknown[]
    ) => SigningMaterial;

    expect(() => new RuntimeMaterial({ arbitrary: true }, "forged body")).toThrow(
      "RFC 9421 signing material must be produced by buildRfc9421SigningMaterial."
    );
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
    } as unknown as SigningMaterial;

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
    const body = BODY;
    const optionalHeaders = { "if-none-match": "*" };
    const timestamps = { ...TIMESTAMPS };
    const input = {
      method: "PUT" as const,
      url: "https://api.example.test/v1/jobs/job:snapshot",
      credentialId: "credential:nmr-dev-ed25519",
      body,
      contentType: "application/json",
      optionalHeaders,
      nonce: NONCE,
      timestamps
    };

    try {
      const materialPromise = buildRfc9421SigningMaterial(input);
      await digestStartedPromise;

      optionalHeaders["if-none-match"] = "drifted";
      timestamps.created = 0;
      input.url = "https://attacker.example/v1/jobs/job:drifted";
      releaseDigest();

      const material = await materialPromise;
      expect(material.headers).toEqual({
        "Content-Type": "application/json",
        "Content-Digest": "sha-256=:F39tfKI/h3heYHS6ygjG6eaeOGgteIuhfz+PVYXvGJY=:",
        "If-None-Match": "*"
      });
      expect(material.nonce).toBe(NONCE);
      expect(material.url).toBe(
        "https://api.example.test/v1/jobs/job:snapshot"
      );
      expect(material.timestamps).toEqual(TIMESTAMPS);
      expect(material.signatureBase).toContain('"if-none-match": *');
    } finally {
      releaseDigest();
      digestSpy.mockRestore();
    }
  });

  it("starts the default signature window after body digest completion", async () => {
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
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000);

    try {
      const materialPromise = buildRfc9421SigningMaterial({
        method: "POST",
        url: "https://api.example.test/v1/jobs",
        credentialId: "credential:nmr-dev-ed25519",
        body: BODY,
        contentType: "application/json",
        nonce: NONCE
      });
      await digestStartedPromise;
      now.mockReturnValue(61_000);
      releaseDigest();

      await expect(materialPromise).resolves.toMatchObject({
        timestamps: { created: 61, expires: 121 }
      });
    } finally {
      releaseDigest();
      now.mockRestore();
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
    expect(Object.isFrozen(signedAfterMutation)).toBe(true);
    expect(Object.isFrozen(signedAfterMutation.headers)).toBe(true);
    expect(Object.isFrozen(signedAfterMutation.coveredComponents)).toBe(true);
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

  it("preserves and escapes a printable RFC 9421 key identifier", async () => {
    const credentialId = 'operator key "primary"\\ed25519';
    const material = await buildRfc9421SigningMaterial({
      method: "GET",
      url: "https://api.example.test/v1/jobs/job:abc",
      credentialId,
      nonce: NONCE,
      timestamps: TIMESTAMPS
    });

    expect(material.credentialId).toBe(credentialId);
    expect(material.signatureInputHeader).toContain(
      'keyid="operator key \\"primary\\"\\\\ed25519"'
    );
    expect(material.signatureBase).toContain(
      'keyid="operator key \\"primary\\"\\\\ed25519"'
    );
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

    for (const credentialId of ["", "credential:bad\nvalue", "credential:café"]) {
      await expect(
        buildRfc9421SigningMaterial({
          method: "GET",
          url: "https://api.example.test/v1/jobs/job:abc",
          credentialId,
          nonce: NONCE,
          timestamps: TIMESTAMPS
        })
      ).rejects.toThrow(/credential id must not be empty|printable ASCII/);
    }

    await expect(
      buildRfc9421SigningMaterial({
        method: "GET",
        url: "https://api.example.test/v1/jobs/job:abc",
        credentialId: "credential:nmr-dev-ed25519",
        nonce: "A" as typeof NONCE,
        timestamps: TIMESTAMPS
      })
    ).rejects.toThrow(
      "Request nonce must encode at least 16 canonical bytes."
    );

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
