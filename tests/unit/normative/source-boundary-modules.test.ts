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

  it("decodes the closed Problem shape without requiring a live API", () => {
    expect(
      decodeProblem(
        401,
        "application/problem+json",
        JSON.stringify({
          status: 401,
          title: "Invalid signature",
          type: "https://api.example.test/problems/invalid-signature",
          instance: "urn:nmr-api:request:request-01HZX",
          request_id: "request:01HZX"
        })
      )
    ).toEqual({
      status: 401,
      title: "Invalid signature",
      type: "https://api.example.test/problems/invalid-signature",
      requestId: "request:01HZX"
    });
  });

  it("decodes the closed input Problem shape only for its status class", () => {
    const inputProblem = {
      status: 400,
      title: "Invalid request input",
      type: "urn:nmr-api:problem:invalid-input",
      instance: "urn:nmr-api:request:req-400",
      request_id: "req-400",
      code: "invalid_project_ref",
      detail: "project_ref must identify a visible Project."
    };
    expect(
      decodeProblem(
        400,
        "application/problem+json",
        JSON.stringify(inputProblem)
      )
    ).toEqual({
      status: 400,
      title: "Invalid request input",
      type: "urn:nmr-api:problem:invalid-input",
      requestId: "req-400",
      code: "invalid_project_ref",
      detail: "project_ref must identify a visible Project."
    });
    expect(
      decodeProblem(
        403,
        "application/problem+json",
        JSON.stringify({ ...inputProblem, status: 403 })
      )
    ).toEqual({ status: 403, title: "HTTP 403" });
  });

  it("accepts only bounded visible-ASCII Problem request identifiers", () => {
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

    for (const requestId of ["!", "request:01HZX", "~".repeat(128)]) {
      expect(problem(requestId)).toMatchObject({ requestId });
    }
    for (const requestId of [
      "",
      " ",
      "request id",
      "request\tid",
      "request\u0001id",
      "request\u007fid",
      "requête",
      "\ud800",
      "r".repeat(129),
      123
    ]) {
      expect(problem(requestId)).not.toHaveProperty("requestId");
    }
  });

  it("normalizes problem details at the transport boundary", () => {
    expect(
      decodeProblem(
        500,
        "application/problem+json",
        JSON.stringify({
          status: 999,
          title: "  Upstream failed  ",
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
      { ...complete, request_id: undefined },
      { ...complete, detail: "unexpected detail" },
      { ...complete, code: "unexpected_code" }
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
