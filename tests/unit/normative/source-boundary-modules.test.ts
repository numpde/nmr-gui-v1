import { describe, expect, it } from "vitest";

import { createApiClient } from "../../../src/api/client";
import { decodeProblemResponseEnvelope } from "../../../src/problem/problem-response";

const decodeProblem = (
  status: number,
  contentType: string | null,
  bodyText: string
) => decodeProblemResponseEnvelope(status, contentType, bodyText).problem;

describe("source boundary modules", () => {
  it("builds API URLs from runtime config", () => {
    const client = createApiClient({
      nmrApiOrigin: "https://api.example.test"
    });

    expect(client.origin).toBe("https://api.example.test");
    expect(client.url("/health")).toBe("https://api.example.test/health");
  });

  it("decodes RFC 7807 problem details without requiring a live API", () => {
    expect(
      decodeProblem(
        401,
        "application/problem+json",
        JSON.stringify({
          status: 401,
          title: "Invalid signature",
          detail: "Signature expired.",
          type: "https://api.example.test/problems/invalid-signature",
          instance: "urn:nmr-api:request:request-01HZX",
          request_id: "request:01HZX"
        })
      )
    ).toEqual({
      status: 401,
      title: "Invalid signature",
      detail: "Signature expired.",
      type: "https://api.example.test/problems/invalid-signature",
      requestId: "request:01HZX"
    });
  });

  it("accepts only bounded non-empty Problem request identifiers", () => {
    const problem = (requestId: unknown) =>
      decodeProblem(
        500,
        "application/problem+json",
        JSON.stringify({
          status: 500,
          title: "Failed",
          type: "urn:nmr-api:problem:failed",
          instance: "urn:nmr-api:request:failed",
          request_id: requestId
        })
      );

    expect(problem("r".repeat(128))).toMatchObject({
      requestId: "r".repeat(128)
    });
    expect(problem(" ")).not.toHaveProperty("requestId");
    expect(problem("r".repeat(129))).not.toHaveProperty("requestId");
    expect(problem(123)).not.toHaveProperty("requestId");
  });

  it("normalizes problem details at the transport boundary", () => {
    expect(
      decodeProblem(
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
      title: "HTTP 500"
    });
    expect(
      decodeProblem(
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
    expect(decodeProblem(502, "text/plain", "bad gateway")).toEqual({
      status: 502,
      title: "HTTP 502"
    });
    expect(
      decodeProblem(500, "application/problem+json", "not-json")
    ).toEqual({
      status: 500,
      title: "HTTP 500"
    });
  });

  it("marks only the API's complete status-correlated Problem shape authoritative", () => {
    const complete = {
      status: 403,
      title: "Authorization denied",
      type: "urn:nmr-api:problem:authorization-denied",
      instance: "urn:nmr-api:request:req-403",
      request_id: "req-403"
    };
    expect(
      decodeProblemResponseEnvelope(
        403,
        "application/problem+json",
        JSON.stringify(complete)
      ).source
    ).toBe("problem-json");
    for (const drift of [
      { ...complete, status: 404 },
      { ...complete, instance: undefined },
      { ...complete, request_id: undefined }
    ]) {
      expect(
        decodeProblemResponseEnvelope(
          403,
          "application/problem+json",
          JSON.stringify(drift)
        ).source
      ).toBe("fallback");
    }
  });
});
