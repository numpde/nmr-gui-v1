import { describe, expect, it } from "vitest";

import { isPublicNonEmptyText } from "../../../src/api/api-scalars";
import { createApiClient } from "../../../src/api/client";
import { decodeProblemResponseEnvelope } from "../../../src/api/problem-response";
import {
  getPublicComponentSchema,
  requirePublicStringExclusionContract
} from "../../../src/api/public-contract-source";

const decodeProblem = (
  status: number,
  contentType: string | null,
  bodyText: string
) => decodeProblemResponseEnvelope(status, contentType, bodyText).problem;

describe("source boundary modules", () => {
  it("derives exclusion-based public text constraints from the API contract", () => {
    expect(isPublicNonEmptyText("visible text")).toBe(true);
    for (const value of ["", " leading", "trailing ", "zero\u200bwidth", 42]) {
      expect(isPublicNonEmptyText(value)).toBe(false);
    }

    const schema = getPublicComponentSchema("NonEmptyText");
    const exclusion = schema?.not as Record<string, unknown> | undefined;
    if (schema === undefined || exclusion === undefined) {
      throw new Error("Missing NonEmptyText exclusion test fixture.");
    }
    const originalPattern = exclusion.pattern;
    exclusion.pattern = "forbidden";
    try {
      const contract = requirePublicStringExclusionContract("NonEmptyText");
      expect(contract.matches("allowed")).toBe(true);
      expect(contract.matches("contains forbidden text")).toBe(false);
      expect(contract.matches(42)).toBe(false);
    } finally {
      exclusion.pattern = originalPattern;
    }

    schema.pattern = "^allowed";
    try {
      expect(() =>
        requirePublicStringExclusionContract("NonEmptyText")
      ).toThrow("one valid excluded string pattern");
    } finally {
      delete schema.pattern;
    }
  });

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

  it("admits input Problems authoritatively only for their status class", () => {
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
    const wrongStatusClass = decodeProblemResponseEnvelope(
      403,
      "application/problem+json",
      JSON.stringify({ ...inputProblem, status: 403 })
    );
    expect(wrongStatusClass).toMatchObject({
      source: "informative-problem-json",
      problem: {
        status: 403,
        title: "Invalid request input",
        type: "urn:nmr-api:problem:invalid-input",
        detail: "project_ref must identify a visible Project."
      }
    });
    const contractInvalidDetail = decodeProblemResponseEnvelope(
      400,
      "application/problem+json",
      JSON.stringify({
        ...inputProblem,
        detail: "project_ref contains\u200bhidden formatting."
      })
    );
    expect(contractInvalidDetail).toMatchObject({
      source: "informative-problem-json",
      problem: {
        status: 400,
        title: "Invalid request input",
        detail: "project_ref contains\u200bhidden formatting."
      }
    });
  });

  it("derives the input-Problem status partition from the public contract", () => {
    const standardStatus = problemSchemaProperty("ProblemDetailsV1", "status");
    const inputStatus = problemSchemaProperty("InputProblemDetailsV1", "status");
    const excluded = standardStatus.not as { enum: number[] };
    const inputStatuses = inputStatus.enum as number[];
    excluded.enum.push(422);
    inputStatuses.push(422);
    try {
      expect(
        decodeProblem(
          422,
          "application/problem+json",
          JSON.stringify({
            status: 422,
            title: "Invalid request input",
            type: "urn:nmr-api:problem:invalid-input",
            instance: "urn:nmr-api:request:req-422",
            request_id: "req-422",
            code: "invalid_specification",
            detail: "The specification could not be interpreted."
          })
        )
      ).toMatchObject({
        status: 422,
        code: "invalid_specification"
      });
    } finally {
      excluded.enum.pop();
      inputStatuses.pop();
    }
  });

  it("derives shared Problem field bounds from the public contract", () => {
    const standardTitle = problemSchemaProperty("ProblemDetailsV1", "title");
    const inputTitle = problemSchemaProperty("InputProblemDetailsV1", "title");
    const standardMaximum = standardTitle.maxLength;
    const inputMaximum = inputTitle.maxLength;
    standardTitle.maxLength = 4;
    inputTitle.maxLength = 4;
    try {
      expect(
        decodeProblemResponseEnvelope(
          403,
          "application/problem+json",
          JSON.stringify({
            status: 403,
            title: "Denied",
            type: "urn:nmr-api:problem:denied",
            instance: "urn:nmr-api:request:req-403",
            request_id: "req-403"
          })
        )
      ).toMatchObject({
        source: "informative-problem-json",
        problem: {
          status: 403,
          title: "Denied",
          type: "urn:nmr-api:problem:denied"
        }
      });
    } finally {
      standardTitle.maxLength = standardMaximum;
      inputTitle.maxLength = inputMaximum;
    }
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
      ).not.toBe("problem-json");
    }
  });
});

function problemSchemaProperty(
  schemaName: string,
  propertyName: string
): Record<string, unknown> {
  const schema = getPublicComponentSchema(schemaName);
  const properties = schema?.properties as Record<string, unknown> | undefined;
  const property = properties?.[propertyName];
  if (typeof property !== "object" || property === null) {
    throw new Error(`Missing ${schemaName}.${propertyName} test fixture.`);
  }
  return property as Record<string, unknown>;
}
