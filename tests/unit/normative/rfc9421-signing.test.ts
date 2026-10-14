import { beforeAll, describe, expect, expectTypeOf, it, vi } from "vitest";

import {
  buildRfc9421SigningMaterial,
  requireRfc9421SignedRequest,
  type Rfc9421SignedRequest,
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
      credentialId: "credential:user:key:v1:36f4a029d90d54fd38dc088257f68413261cbc7d82bec9d4627592edb885a266",
      body: BODY,
      contentType: "application/json",
      nonce: NONCE,
      timestamps: TIMESTAMPS
    });

    expect(material.credentialId).toBe("credential:user:key:v1:36f4a029d90d54fd38dc088257f68413261cbc7d82bec9d4627592edb885a266");
    expect(material.coveredComponents).toEqual([
      "@method",
      "@authority",
      "@path",
      "@query",
      "content-type",
      "content-digest"
    ]);
    expect(material.headers).toEqual({
      "Content-Type": "application/json",
      "Content-Digest": "sha-256=:F39tfKI/h3heYHS6ygjG6eaeOGgteIuhfz+PVYXvGJY=:"
    });
    expect(material.signatureInputHeader).toBe(
      'sig-abc=("@method" "@authority" "@path" "@query" "content-type" "content-digest");created=1782360000;expires=1782360060;nonce="AAECAwQFBgcICQoLDA0ODw";keyid="credential:user:key:v1:36f4a029d90d54fd38dc088257f68413261cbc7d82bec9d4627592edb885a266";tag="nmr-api-v1"'
    );
    expect(material.signatureBase).toBe(
      [
        '"@method": PUT',
        '"@authority": api.example.test',
        '"@path": /v1/jobs/018f-test',
        '"@query": ?project_id=project%3Atest',
        '"content-type": application/json',
        '"content-digest": sha-256=:F39tfKI/h3heYHS6ygjG6eaeOGgteIuhfz+PVYXvGJY=:',
        '"@signature-params": ("@method" "@authority" "@path" "@query" "content-type" "content-digest");created=1782360000;expires=1782360060;nonce="AAECAwQFBgcICQoLDA0ODw";keyid="credential:user:key:v1:36f4a029d90d54fd38dc088257f68413261cbc7d82bec9d4627592edb885a266";tag="nmr-api-v1"'
      ].join("\n")
    );

    const signed = await signRfc9421SigningMaterial(
      SIGNING_CREDENTIAL,
      material
    );
    expect(signed.headers.Signature).toBe(
      "sig-abc=:ZRSrwaxvdeIuc5GbVbecKqPBAUh/o3B5yerlcqvRGAtEej4Kq7H8NGmYkKhs4HMA67KIVmfOPM3zWDVdqrSlDA==:"
    );
    expect(signed.body).toBe(BODY);
    expect("signatureBase" in signed).toBe(false);
    expect(JSON.stringify(signed)).not.toContain("00".repeat(32));
  });

  it("can sign already-built material so previews and signed headers match", async () => {
    const input = {
      method: "GET" as const,
      url: "https://api.example.test/v1/jobs/job:preview",
      credentialId: "credential:user:key:v1:36f4a029d90d54fd38dc088257f68413261cbc7d82bec9d4627592edb885a266",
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
    expectTypeOf(signed.method).toEqualTypeOf<"GET">();
    expectTypeOf(signed.body).toEqualTypeOf<undefined>();
    expect(requireRfc9421SignedRequest(signed)).toBe(signed);
  });

  it("preserves literal method and body types in an opaque signed capability", async () => {
    const material = await buildRfc9421SigningMaterial({
      method: "POST",
      url: "https://api.example.test/v1/jobs",
      credentialId: "credential:user:key:v1:36f4a029d90d54fd38dc088257f68413261cbc7d82bec9d4627592edb885a266",
      body: BODY,
      contentType: "application/json",
      nonce: NONCE,
      timestamps: TIMESTAMPS
    });
    const signed = await signRfc9421SigningMaterial(SIGNING_CREDENTIAL, material);

    expectTypeOf(signed.method).toEqualTypeOf<"POST">();
    expectTypeOf(signed.body).toMatchTypeOf<string>();
    expect(requireRfc9421SignedRequest(signed)).toBe(signed);
    expect(signed.body).toBe(BODY);
    expect(Object.isFrozen(signed)).toBe(true);
    expect(Object.isFrozen(signed.headers)).toBe(true);
    expect(Object.isFrozen(signed.coveredComponents)).toBe(true);
  });

  it("rejects structural copies and direct runtime construction", async () => {
    const material = await buildRfc9421SigningMaterial({
      method: "GET",
      url: "https://api.example.test/v1/jobs/job:opaque",
      credentialId: "credential:user:key:v1:36f4a029d90d54fd38dc088257f68413261cbc7d82bec9d4627592edb885a266",
      nonce: NONCE,
      timestamps: TIMESTAMPS
    });
    const signed = await signRfc9421SigningMaterial(SIGNING_CREDENTIAL, material);
    const copied = {
      method: signed.method,
      url: signed.url,
      headers: { ...signed.headers },
      body: signed.body,
      coveredComponents: [...signed.coveredComponents],
      nonce: signed.nonce,
      created: signed.created,
      expires: signed.expires
    };
    const prototypeForgery = Object.create(Object.getPrototypeOf(signed));
    const RuntimeSignedRequest = signed.constructor as new (
      ...args: unknown[]
    ) => Rfc9421SignedRequest;

    expect(() => requireRfc9421SignedRequest(copied)).toThrow(
      "RFC 9421 signed requests must be produced by signRfc9421SigningMaterial."
    );
    expectTypeOf(copied).not.toMatchTypeOf<Rfc9421SignedRequest>();
    expect(() => requireRfc9421SignedRequest(prototypeForgery)).toThrow(
      "RFC 9421 signed requests must be produced by signRfc9421SigningMaterial."
    );
    expect(() => new RuntimeSignedRequest({}, {}, undefined)).toThrow(
      "RFC 9421 signed requests must be produced by signRfc9421SigningMaterial."
    );
  });

  it("rejects direct runtime construction through a built value", async () => {
    const built = await buildRfc9421SigningMaterial({
      method: "GET",
      url: "https://api.example.test/v1/jobs/job:constructor",
      credentialId: "credential:user:key:v1:36f4a029d90d54fd38dc088257f68413261cbc7d82bec9d4627592edb885a266",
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
      credentialId: "credential:user:key:v1:36f4a029d90d54fd38dc088257f68413261cbc7d82bec9d4627592edb885a266",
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
    const timestamps = { ...TIMESTAMPS };
    const input = {
      method: "PUT" as const,
      url: "https://api.example.test/v1/jobs/job:snapshot",
      credentialId: "credential:user:key:v1:36f4a029d90d54fd38dc088257f68413261cbc7d82bec9d4627592edb885a266",
      body,
      contentType: "application/json",
      nonce: NONCE,
      timestamps
    };

    try {
      const materialPromise = buildRfc9421SigningMaterial(input);
      await digestStartedPromise;

      timestamps.created = 0;
      input.url = "https://attacker.example/v1/jobs/job:drifted";
      releaseDigest();

      const material = await materialPromise;
      expect(material.headers).toEqual({
        "Content-Type": "application/json",
        "Content-Digest": "sha-256=:F39tfKI/h3heYHS6ygjG6eaeOGgteIuhfz+PVYXvGJY=:"
      });
      expect(material.nonce).toBe(NONCE);
      expect(material.url).toBe(
        "https://api.example.test/v1/jobs/job:snapshot"
      );
      expect(material.timestamps).toEqual(TIMESTAMPS);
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
        credentialId: "credential:user:key:v1:36f4a029d90d54fd38dc088257f68413261cbc7d82bec9d4627592edb885a266",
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
      credentialId: "credential:user:key:v1:36f4a029d90d54fd38dc088257f68413261cbc7d82bec9d4627592edb885a266",
      body: BODY,
      contentType: "application/json",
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
      (material.headers as Record<string, string>)["Content-Type"] = "text/plain";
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
      credentialId: "credential:user:key:v1:36f4a029d90d54fd38dc088257f68413261cbc7d82bec9d4627592edb885a266",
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
      credentialId: "credential:user:key:v1:51375897995b2e790bddd7dc18a1da4da2d987748d174e0b3408846c6c2e9264",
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
      credentialId: "credential:user:key:v1:36f4a029d90d54fd38dc088257f68413261cbc7d82bec9d4627592edb885a266",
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

  it("rejects key identifiers outside the generated API profile", async () => {
    for (const credentialId of [
      'operator key "primary"\\ed25519',
      `credential:${"a".repeat(129)}`
    ]) {
      await expect(buildRfc9421SigningMaterial({
        method: "GET",
        url: "https://api.example.test/v1/jobs/job:abc",
        credentialId,
        nonce: NONCE,
        timestamps: TIMESTAMPS
      })).rejects.toThrow(/credential-reference pattern.*at most 128 characters/);
    }
  });

  it("rejects targets and body headers outside the API request profile", async () => {
    await expect(
      buildRfc9421SigningMaterial({
        method: "GET",
        url: "http://api.example.test/v1/jobs/job:abc",
        credentialId: "credential:user:key:v1:36f4a029d90d54fd38dc088257f68413261cbc7d82bec9d4627592edb885a266",
        nonce: NONCE,
        timestamps: TIMESTAMPS
      })
    ).rejects.toThrow("RFC 9421 signed requests must use an https URL.");

    await expect(
      buildRfc9421SigningMaterial({
        method: "PUT",
        url: "https://api.example.test/v1/jobs/job%3Aabc",
        credentialId: "credential:user:key:v1:36f4a029d90d54fd38dc088257f68413261cbc7d82bec9d4627592edb885a266",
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
        credentialId: "credential:user:key:v1:36f4a029d90d54fd38dc088257f68413261cbc7d82bec9d4627592edb885a266",
        nonce: NONCE,
        timestamps: TIMESTAMPS
      })
    ).rejects.toThrow("Signed request path must not contain dot segments.");

    await expect(
      buildRfc9421SigningMaterial({
        method: "GET",
        url: "https://api.example.test/v1/jobs/%2e%2e/job:abc",
        credentialId: "credential:user:key:v1:36f4a029d90d54fd38dc088257f68413261cbc7d82bec9d4627592edb885a266",
        nonce: NONCE,
        timestamps: TIMESTAMPS
      })
    ).rejects.toThrow("Signed request path must be canonical unescaped ASCII.");

    await expect(
      buildRfc9421SigningMaterial({
        method: "GET",
        url: "https://api.example.test/v1\\..\\secret",
        credentialId: "credential:user:key:v1:36f4a029d90d54fd38dc088257f68413261cbc7d82bec9d4627592edb885a266",
        nonce: NONCE,
        timestamps: TIMESTAMPS
      })
    ).rejects.toThrow("Signed request path must be canonical unescaped ASCII.");

    await expect(
      buildRfc9421SigningMaterial({
        method: "GET",
        url: "https://api.example.test\\v1\\..\\secret",
        credentialId: "credential:user:key:v1:36f4a029d90d54fd38dc088257f68413261cbc7d82bec9d4627592edb885a266",
        nonce: NONCE,
        timestamps: TIMESTAMPS
      })
    ).rejects.toThrow("Signed request path must be canonical unescaped ASCII.");

    await expect(
      buildRfc9421SigningMaterial({
        method: "GET",
        url: "https://api.example.test/v1/jobs/job:abc#frag",
        credentialId: "credential:user:key:v1:36f4a029d90d54fd38dc088257f68413261cbc7d82bec9d4627592edb885a266",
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
        method: "get" as never,
        url: "https://api.example.test/v1/jobs/job:abc",
        credentialId: "credential:user:key:v1:36f4a029d90d54fd38dc088257f68413261cbc7d82bec9d4627592edb885a266",
        nonce: NONCE,
        timestamps: TIMESTAMPS
      })
    ).rejects.toThrow("Signed request uses an unsupported HTTP method.");

    for (const credentialId of ["", "credential:bad\nvalue", "credential:café"]) {
      await expect(
        buildRfc9421SigningMaterial({
          method: "GET",
          url: "https://api.example.test/v1/jobs/job:abc",
          credentialId,
          nonce: NONCE,
          timestamps: TIMESTAMPS
        })
      ).rejects.toThrow(/credential-reference pattern|printable ASCII/);
    }

    await expect(
      buildRfc9421SigningMaterial({
        method: "GET",
        url: "https://api.example.test/v1/jobs/job:abc",
        credentialId: "credential:user:key:v1:36f4a029d90d54fd38dc088257f68413261cbc7d82bec9d4627592edb885a266",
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
        credentialId: "credential:user:key:v1:36f4a029d90d54fd38dc088257f68413261cbc7d82bec9d4627592edb885a266",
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
