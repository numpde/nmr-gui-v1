import { describe, expect, it } from "vitest";

import { createApiClient } from "../../../src/api/client";
import { normalizeCredentialMetadata } from "../../../src/auth/credential-metadata";
import { decodeProblemResponse } from "../../../src/problem/problem-response";

describe("source boundary modules", () => {
  it("builds API URLs from runtime config", () => {
    const client = createApiClient({
      nmrApiOrigin: "https://api.example.test"
    });

    expect(client.origin).toBe("https://api.example.test");
    expect(client.url("/health")).toBe("https://api.example.test/health");
  });

  it("normalizes credential display metadata without accepting empty ids", () => {
    expect(normalizeCredentialMetadata("operator-key")).toEqual({
      keyId: "operator-key"
    });
    expect(() => normalizeCredentialMetadata(" credential:test ")).toThrow(
      "Credential key id must be non-empty printable text without surrounding whitespace."
    );
    expect(() => normalizeCredentialMetadata("credential:\ntest")).toThrow(
      "Credential key id must be non-empty printable text without surrounding whitespace."
    );
  });

  it("decodes RFC 7807 problem details without requiring a live API", () => {
    expect(
      decodeProblemResponse(
        401,
        "application/problem+json",
        JSON.stringify({
          status: 401,
          title: "Invalid signature",
          detail: "Signature expired.",
          type: "https://api.example.test/problems/invalid-signature"
        })
      )
    ).toEqual({
      status: 401,
      title: "Invalid signature",
      detail: "Signature expired.",
      type: "https://api.example.test/problems/invalid-signature"
    });
  });

  it("normalizes problem details at the transport boundary", () => {
    expect(
      decodeProblemResponse(
        500,
        "application/problem+json",
        JSON.stringify({
          status: 999,
          title: "  Upstream failed  ",
          detail: "  retry later  ",
          type: "  urn:nmr-api:problem:upstream  "
        })
      )
    ).toEqual({
      status: 500,
      title: "Upstream failed",
      detail: "retry later",
      type: "urn:nmr-api:problem:upstream"
    });
    expect(
      decodeProblemResponse(
        502,
        "application/problem+json",
        JSON.stringify({
          status: 200.5,
          title: "   ",
          detail: "",
          type: "  "
        })
      )
    ).toEqual({
      status: 502,
      title: "HTTP 502"
    });
  });

  it("falls back when a response is not a usable problem document", () => {
    expect(decodeProblemResponse(502, "text/plain", "bad gateway")).toEqual({
      status: 502,
      title: "HTTP 502"
    });
    expect(
      decodeProblemResponse(500, "application/problem+json", "not-json")
    ).toEqual({
      status: 500,
      title: "HTTP 500"
    });
  });
});
