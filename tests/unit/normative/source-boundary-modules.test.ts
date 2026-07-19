import { describe, expect, it } from "vitest";

import { isPublicNonEmptyText } from "../../../src/api/api-scalars";
import { createApiClient } from "../../../src/api/client";
import {
  ANALYSIS_KIND_ITEM_KEYS,
  ANALYSIS_KIND_LIST_RESPONSE_KEYS,
  ANALYSIS_RESULT_LIST_ITEM_KEYS,
  JOB_ANALYSIS_RESULT_LIST_RESPONSE_KEYS,
  JOB_ANALYSIS_RESULT_READ_RESPONSE_KEYS,
  JOB_CANCELLATION_RESPONSE_KEYS,
  JOB_CREATE_RESPONSE_KEYS,
  JOB_DESCRIPTION_UPDATE_RESPONSE_KEYS,
  JOB_LIST_RESPONSE_KEYS,
  JOB_READ_RESPONSE_KEYS,
  JOB_SNAPSHOT_KEYS,
  PROJECT_ITEM_KEYS,
  PROJECT_LIST_RESPONSE_KEYS
} from "../../../src/api/contract";
import {
  createProblemResponseContract,
  decodeProblemResponseEnvelope,
  type ProblemResponseContract
} from "../../../src/api/problem-response";
import {
  createPublicContractSource,
  PUBLIC_CONTRACT_SOURCE,
  readPublicStringExclusionContract
} from "../../../src/api/public-contract-source";

const decodeProblem = (
  status: number,
  contentType: string | null,
  bodyText: string
) => decodeProblemResponseEnvelope(status, contentType, bodyText).problem;

describe("source boundary modules", () => {
  it("keeps exported response vocabularies immutable", () => {
    const vocabularies = [
      ANALYSIS_KIND_ITEM_KEYS,
      ANALYSIS_KIND_LIST_RESPONSE_KEYS,
      ANALYSIS_RESULT_LIST_ITEM_KEYS,
      JOB_ANALYSIS_RESULT_LIST_RESPONSE_KEYS,
      JOB_ANALYSIS_RESULT_READ_RESPONSE_KEYS,
      JOB_CANCELLATION_RESPONSE_KEYS,
      JOB_CREATE_RESPONSE_KEYS,
      JOB_DESCRIPTION_UPDATE_RESPONSE_KEYS,
      JOB_LIST_RESPONSE_KEYS,
      JOB_READ_RESPONSE_KEYS,
      JOB_SNAPSHOT_KEYS,
      PROJECT_ITEM_KEYS,
      PROJECT_LIST_RESPONSE_KEYS
    ];

    expect(vocabularies.every(Object.isFrozen)).toBe(true);
  });

  it("exposes the checked-in contract as an immutable source", () => {
    const path = PUBLIC_CONTRACT_SOURCE.getPathItem("/v1/jobs");
    const schema = PUBLIC_CONTRACT_SOURCE.getSchema("ProblemDetailsV1");
    const properties = schema?.properties;

    expect(Array.isArray(PUBLIC_CONTRACT_SOURCE.security)).toBe(true);
    expect(path).toBeDefined();
    expect(schema).toBeDefined();
    expect(typeof properties).toBe("object");
    expect(Object.isFrozen(PUBLIC_CONTRACT_SOURCE.security)).toBe(true);
    expect(Object.isFrozen(path)).toBe(true);
    expect(Object.isFrozen(schema)).toBe(true);
    expect(Object.isFrozen(properties)).toBe(true);
  });

  it("rejects a contract version whose schema semantics it does not implement", () => {
    expect(() => createPublicContractSource({ openapi: "3.0.3", paths: {} }))
      .toThrow("Public API contract snapshot is malformed");
    for (const field of ["paths", "security", "components"] as const) {
      const document = clonedComponentDocument() as Record<string, unknown>;
      delete document[field];
      expect(() => createPublicContractSource(document))
        .toThrow("Public API contract snapshot is malformed");
    }
    for (const group of ["parameters", "responses", "schemas", "securitySchemes"] as const) {
      const document = clonedComponentDocument();
      delete document.components[group];
      expect(() => createPublicContractSource(document))
        .toThrow("Public API contract snapshot is malformed");
    }
  });

  it("derives exclusion-based public text constraints from the API contract", () => {
    expect(isPublicNonEmptyText("visible text")).toBe(true);
    for (const value of ["", " leading", "trailing ", "zero\u200bwidth", 42]) {
      expect(isPublicNonEmptyText(value)).toBe(false);
    }

    const document = clonedComponentDocument();
    const schema = componentSchema(document, "NonEmptyText");
    const exclusion = schema?.not as Record<string, unknown> | undefined;
    if (schema === undefined || exclusion === undefined) {
      throw new Error("Missing NonEmptyText exclusion test fixture.");
    }
    exclusion.pattern = "forbidden";
    const contract = readPublicStringExclusionContract(
      schema,
      "API contract NonEmptyText"
    );
    expect(contract.excludes("allowed")).toBe(false);
    expect(contract.excludes("contains forbidden text")).toBe(true);
    expect(contract.excludes(42)).toBe(false);
    expect(contract.matches("allowed")).toBe(true);
    expect(contract.matches("contains forbidden text")).toBe(false);
    expect(contract.matches(42)).toBe(false);

    schema.pattern = "^allowed";
    expect(() =>
      readPublicStringExclusionContract(schema, "API contract NonEmptyText")
    ).toThrow("one valid excluded string pattern");
  });

  it("builds API URLs from runtime config", () => {
    const client = createApiClient({
      nmrApiOrigin: "https://api.example.test"
    });

    expect(client.origin).toBe("https://api.example.test");
    expect(client.url("/health")).toBe("https://api.example.test/health");
    expect(Object.isFrozen(client)).toBe(true);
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
      source: "fallback",
      problem: {
        status: 403,
        title: "HTTP 403"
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
      source: "fallback",
      problem: { status: 400, title: "HTTP 400" }
    });
    expect(decodeProblemResponseEnvelope(
      503,
      "application/problem+json",
      JSON.stringify({
        status: 503,
        title: "Unavailable",
        type: "urn:nmr-edge:problem:unavailable",
        extra: "not admitted"
      })
    ).source).toBe("fallback");
  });

  it("preserves admitted Problem text exactly as received", () => {
    expect(decodeProblemResponseEnvelope(
      502,
      "application/problem+json",
      JSON.stringify({
        status: 502,
        title: "  Gateway unavailable  ",
        type: "  urn:nmr-edge:problem:upstream-unavailable  "
      })
    )).toMatchObject({
      source: "informative-problem-json",
      problem: {
        title: "  Gateway unavailable  ",
        type: "  urn:nmr-edge:problem:upstream-unavailable  "
      }
    });
  });

  it("derives the input-Problem status partition from the public contract", () => {
    const document = clonedComponentDocument();
    const standardStatus = problemSchemaProperty(
      document,
      "ProblemDetailsV1",
      "status"
    );
    const inputStatus = problemSchemaProperty(
      document,
      "InputProblemDetailsV1",
      "status"
    );
    const excluded = standardStatus.not as { enum: number[] };
    const inputStatuses = inputStatus.enum as number[];
    excluded.enum.push(422);
    inputStatuses.push(422);
    const contract = createProblemResponseContract(
      createPublicContractSource(document)
    );
    expect(
      decodeProblemWith(
        contract,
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
  });

  it("derives shared Problem field bounds from the public contract", () => {
    const document = clonedComponentDocument();
    const standardTitle = problemSchemaProperty(
      document,
      "ProblemDetailsV1",
      "title"
    );
    const inputTitle = problemSchemaProperty(
      document,
      "InputProblemDetailsV1",
      "title"
    );
    standardTitle.maxLength = 4;
    inputTitle.maxLength = 4;
    const contract = createProblemResponseContract(
      createPublicContractSource(document)
    );
    expect(
      contract.decode(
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
      source: "fallback",
      problem: { status: 403, title: "HTTP 403" }
    });
  });

  it("admits an immutable Problem projection from its component source", () => {
    const document = clonedComponentDocument();
    const source = createPublicContractSource(document);
    const inputTitle = problemSchemaProperty(
      document,
      "InputProblemDetailsV1",
      "title"
    );
    const inputStatus = problemSchemaProperty(
      document,
      "InputProblemDetailsV1",
      "status"
    );
    const contract = createProblemResponseContract(source);
    expect(Object.isFrozen(source.getSchema("InputProblemDetailsV1"))).toBe(true);

    expect(() => {
      inputTitle.maxLength = 1;
    }).not.toThrow();
    (inputStatus.enum as number[]).push(422);

    expect(contract.expectedResponseRef("400")).toBe(
      "#/components/responses/InputProblemResponse"
    );
    expect(contract.expectedResponseRef("422")).toBe(
      "#/components/responses/ProblemResponse"
    );
    const decoded = contract.decode(
        400,
        "application/problem+json",
        JSON.stringify({
          status: 400,
          title: "Invalid request input",
          type: "urn:nmr-api:problem:invalid-input",
          instance: "urn:nmr-api:request:req-400",
          request_id: "req-400",
          code: "invalid_project_ref",
          detail: "project_ref is invalid."
        })
      );
    expect(decoded).toMatchObject({
      source: "problem-json",
      problem: { title: "Invalid request input" }
    });
    expect(Object.isFrozen(decoded)).toBe(true);
    expect(Object.isFrozen(decoded.problem)).toBe(true);
  });

  it("fails closed when the injected Problem components are incomplete", () => {
    const document = clonedComponentDocument();
    const response = componentResponse(document, "ProblemResponse");
    if (response === undefined) {
      throw new Error("Missing ProblemResponse test fixture.");
    }
    delete response.headers;

    expect(() => createProblemResponseContract(
      createPublicContractSource(document)
    )).toThrow(
      "API contract Problem responses must keep their reviewed status-partitioned shapes."
    );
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
  document: ComponentDocument,
  schemaName: string,
  propertyName: string
): Record<string, unknown> {
  const schema = componentSchema(document, schemaName);
  const properties = schema?.properties as Record<string, unknown> | undefined;
  const property = properties?.[propertyName];
  if (typeof property !== "object" || property === null) {
    throw new Error(`Missing ${schemaName}.${propertyName} test fixture.`);
  }
  return property as Record<string, unknown>;
}

type ComponentDocument = {
  openapi: "3.1.1";
  paths: Record<string, unknown>;
  security: readonly unknown[];
  components: {
    parameters: Record<string, unknown>;
    schemas: Record<string, unknown>;
    responses: Record<string, unknown>;
    securitySchemes: Record<string, unknown>;
  };
};

function componentSchema(
  document: ComponentDocument,
  name: string
): Record<string, unknown> | undefined {
  const value = document.components.schemas[name];
  return typeof value === "object" && value !== null
    ? value as Record<string, unknown>
    : undefined;
}

function componentResponse(
  document: ComponentDocument,
  name: string
): Record<string, unknown> | undefined {
  const value = document.components.responses[name];
  return typeof value === "object" && value !== null
    ? value as Record<string, unknown>
    : undefined;
}

function clonedComponentDocument(): ComponentDocument {
  const schemaNames = [
    "InputProblemDetailsV1",
    "NonEmptyText",
    "ProblemDetailsV1"
  ];
  const responseNames = ["InputProblemResponse", "ProblemResponse"];
  const schemas = Object.fromEntries(
    schemaNames.map((name) => [
      name,
      structuredClone(PUBLIC_CONTRACT_SOURCE.getSchema(name))
    ])
  );
  const responses = Object.fromEntries(
    responseNames.map((name) => [
      name,
      structuredClone(PUBLIC_CONTRACT_SOURCE.getResponse(name))
    ])
  );
  return {
    openapi: "3.1.1",
    paths: {},
    security: [],
    components: { parameters: {}, schemas, responses, securitySchemes: {} }
  };
}

function decodeProblemWith(
  contract: ProblemResponseContract,
  status: number,
  contentType: string | null,
  bodyText: string
) {
  return contract.decode(status, contentType, bodyText).problem;
}
