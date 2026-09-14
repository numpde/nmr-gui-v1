import { describe, expect, it } from "vitest";

import { isResultSchemaId } from "../../../src/api/result-schema-id";
import { createApiClient } from "../../../src/api/client";
import {
  ANALYSIS_KIND_ITEM_KEYS,
  ANALYSIS_KIND_LIST_RESPONSE_KEYS,
  ANALYSIS_RESULT_LIST_ITEM_KEYS,
  EXECUTION_ATTEMPT_LIST_ITEM_KEYS,
  EXECUTION_ATTEMPT_LIST_ITEM_REQUIRED_KEYS,
  JOB_ANALYSIS_RESULT_LIST_RESPONSE_KEYS,
  JOB_ANALYSIS_RESULT_READ_RESPONSE_KEYS,
  JOB_CANCELLATION_RESPONSE_KEYS,
  JOB_EXECUTION_ATTEMPT_LIST_RESPONSE_KEYS,
  JOB_CREATE_RESPONSE_KEYS,
  JOB_DESCRIPTION_UPDATE_RESPONSE_KEYS,
  JOB_LIST_RESPONSE_KEYS,
  JOB_READ_RESPONSE_KEYS,
  JOB_SNAPSHOT_KEYS,
  PROJECT_ITEM_KEYS,
  PROJECT_LIST_RESPONSE_KEYS,
  PROVIDER_EXECUTION_CONDITION_KEYS,
  PROVIDER_EXECUTION_FAILURE_KEYS,
  createAuthenticationVerificationOperation,
  createJobCancellationContract,
  getJobCreateOperation
} from "../../../src/api/contract";
import {
  createOperationProblemResponseContract
} from "../../../src/api/problem-response";
import {
  createNmrApiTopologyHeaderContract,
  createNmrApiTopologyResponseContract
} from "../../../src/api/nmr-api-topology-header";
import {
  clonePublicApiContractSnapshot,
  createPublicContractSource,
  isPublicSchemaReferenceTo,
  PUBLIC_CONTRACT_SOURCE,
  readPublicOperationAuthorizationActions,
  readPublicStringExclusionContract
} from "../../../src/api/public-contract-source";

const decodeProblem = (
  status: number,
  contentType: string | null,
  bodyText: string
) => getJobCreateOperation().problemResponse
  .decode(status, contentType, bodyText).problem;

describe("source boundary modules", () => {
  it("keeps exported response vocabularies immutable", () => {
    const vocabularies = [
      ANALYSIS_KIND_ITEM_KEYS,
      ANALYSIS_KIND_LIST_RESPONSE_KEYS,
      ANALYSIS_RESULT_LIST_ITEM_KEYS,
      EXECUTION_ATTEMPT_LIST_ITEM_KEYS,
      EXECUTION_ATTEMPT_LIST_ITEM_REQUIRED_KEYS,
      JOB_ANALYSIS_RESULT_LIST_RESPONSE_KEYS,
      JOB_ANALYSIS_RESULT_READ_RESPONSE_KEYS,
      JOB_CANCELLATION_RESPONSE_KEYS,
      JOB_EXECUTION_ATTEMPT_LIST_RESPONSE_KEYS,
      JOB_CREATE_RESPONSE_KEYS,
      JOB_DESCRIPTION_UPDATE_RESPONSE_KEYS,
      JOB_LIST_RESPONSE_KEYS,
      JOB_READ_RESPONSE_KEYS,
      JOB_SNAPSHOT_KEYS,
      PROJECT_ITEM_KEYS,
      PROJECT_LIST_RESPONSE_KEYS,
      PROVIDER_EXECUTION_CONDITION_KEYS,
      PROVIDER_EXECUTION_FAILURE_KEYS
    ];

    expect(vocabularies.every(Object.isFrozen)).toBe(true);
  });

  it("exposes the checked-in contract as an immutable source", () => {
    const path = PUBLIC_CONTRACT_SOURCE.getPathItem("/v1/jobs");
    const schema = PUBLIC_CONTRACT_SOURCE.getSchema("JobSpecificationV1");

    expect(Array.isArray(PUBLIC_CONTRACT_SOURCE.security)).toBe(true);
    expect(path).toBeDefined();
    expect(schema).toBeDefined();
    expect(schema?.type).toBe("string");
    expect(Object.isFrozen(PUBLIC_CONTRACT_SOURCE.security)).toBe(true);
    expect(Object.isFrozen(path)).toBe(true);
    expect(Object.isFrozen(schema)).toBe(true);
  });

  it("admits only non-evaluative prose beside public schema references", () => {
    const ref = "#/components/schemas/JobRef";
    expect(isPublicSchemaReferenceTo({ $ref: ref }, "JobRef")).toBe(true);
    expect(isPublicSchemaReferenceTo({
      $ref: ref,
      $comment: "Internal note.",
      description: "A Job reference.",
      title: "Job reference"
    }, "JobRef")).toBe(true);

    for (const candidate of [
      { $ref: "#/components/schemas/ProjectRef" },
      { $ref: ref, description: 42 },
      { $ref: ref, const: "job:other" },
      { $ref: ref, "x-client-policy": true }
    ]) {
      expect(isPublicSchemaReferenceTo(candidate, "JobRef")).toBe(false);
    }
  });

  it("admits authorization inventories without mirroring action policy", () => {
    expect(readPublicOperationAuthorizationActions({
      "x-nmr-authorization-actions": ["first", "second"]
    }, "Test operation")).toEqual(["first", "second"]);

    for (const actions of [
      undefined,
      [],
      [""],
      ["same", "same"],
      ["valid", 42]
    ]) {
      expect(() => readPublicOperationAuthorizationActions({
        "x-nmr-authorization-actions": actions
      }, "Test operation")).toThrow(
        "Test operation must publish authorization actions."
      );
    }
  });

  it("admits the cancellation authorization inventory from its source", () => {
    const document = clonedComponentDocument();
    const operation = contractOperation(
      document,
      "/v1/jobs/{job_ref}/cancellation",
      "put"
    );
    operation["x-nmr-authorization-actions"] = ["test.job.cancel"];
    expect(createJobCancellationContract(
      createPublicContractSource(document)
    ).operation).toMatchObject({ method: "PUT" });

    operation["x-nmr-authorization-actions"] = ["first", "second"];
    expect(createJobCancellationContract(
      createPublicContractSource(document)
    ).operation).toMatchObject({ method: "PUT" });
  });

  it("captures cancellation certainty from the admitted source", () => {
    const document = clonedComponentDocument();
    const operation = contractOperation(
      document,
      "/v1/jobs/{job_ref}/cancellation",
      "put"
    );
    const certainty = operation["x-nmr-outcome-certainty"] as Record<
      string,
      unknown
    >;
    certainty["rejected-statuses"] = [401];

    const contract = createJobCancellationContract(
      createPublicContractSource(document)
    );

    expect(Object.keys(contract).sort()).toEqual([
      "isDefinitiveRejectionStatus",
      "operation"
    ]);
    expect(contract.isDefinitiveRejectionStatus(401)).toBe(true);
    expect(contract.isDefinitiveRejectionStatus(400)).toBe(false);
  });

  it("admits cancellation as one 200 response with no Location semantics", () => {
    const document = clonedComponentDocument();
    const operation = contractOperation(
      document,
      "/v1/jobs/{job_ref}/cancellation",
      "put"
    );
    const responses = operation.responses as Record<string, unknown>;
    expect(Object.keys(responses).filter((status) => /^2[0-9]{2}$/u.test(status)))
      .toEqual(["200"]);
    const response = operationResponse(
      document,
      "/v1/jobs/{job_ref}/cancellation",
      "put",
      "200"
    );
    expect((response.headers as Record<string, unknown>).Location).toBeUndefined();
    expect(createJobCancellationContract(
      createPublicContractSource(document)
    ).operation).toMatchObject({ method: "PUT" });

    const drifted = clonedComponentDocument();
    const driftedOperation = contractOperation(
      drifted,
      "/v1/jobs/{job_ref}/cancellation",
      "put"
    );
    const driftedResponses = driftedOperation.responses as Record<string, unknown>;
    driftedResponses["201"] = driftedResponses["200"];
    expect(() => createJobCancellationContract(
      createPublicContractSource(drifted)
    )).toThrow("exact signed bodyless mutation");
  });

  it("allows cancellation schema-reference prose that cannot change values", () => {
    const document = clonedComponentDocument();
    const request = componentSchema(document, "JobCancellationRequestV1");
    const properties = request?.properties as Record<string, unknown>;
    (properties.job_ref as Record<string, unknown>).description =
      "The Job selected for cancellation.";

    expect(createJobCancellationContract(
      createPublicContractSource(document)
    ).operation).toMatchObject({ method: "PUT" });
  });

  it.each([
    ["a path-schema reference sibling", (document: ComponentDocument) => {
      const operation = contractOperation(
        document,
        "/v1/jobs/{job_ref}/cancellation",
        "put"
      );
      const parameter = (operation.parameters as Record<string, unknown>[])[0];
      if (parameter === undefined) throw new Error("Missing path parameter fixture.");
      (parameter.schema as Record<string, unknown>).const = "job:other";
    }],
    ["a response-content reference sibling", (document: ComponentDocument) => {
      const response = operationResponse(
        document,
        "/v1/jobs/{job_ref}/cancellation",
        "put",
        "200"
      );
      const content = response.content as Record<string, unknown>;
      const jsonContent = content["application/json"] as Record<string, unknown>;
      (jsonContent.schema as Record<string, unknown>).const = null;
    }]
  ])("rejects cancellation contracts with %s", (_description, mutate) => {
    const document = clonedComponentDocument();
    mutate(document);

    expect(() => createJobCancellationContract(
      createPublicContractSource(document)
    )).toThrow("exact signed bodyless mutation");
  });

  it("rejects unsupported versions and malformed lookup containers", () => {
    expect(() => createPublicContractSource({ openapi: "3.0.3", paths: {} }))
      .toThrow("Public API contract snapshot is malformed");
    for (const [field, malformed] of [
      ["paths", []],
      ["components", []],
      ["security", {}]
    ] as const) {
      const document = clonedComponentDocument() as Record<string, unknown>;
      document[field] = malformed;
      expect(() => createPublicContractSource(document))
        .toThrow("Public API contract snapshot is malformed");
    }
    for (const group of ["headers", "parameters", "schemas", "securitySchemes"] as const) {
      const document = clonedComponentDocument();
      (document.components as Record<string, unknown>)[group] = [];
      expect(() => createPublicContractSource(document))
        .toThrow("Public API contract snapshot is malformed");
    }
  });

  it("keeps optional OpenAPI containers outside generic lookup policy", () => {
    const withoutPaths = clonedComponentDocument() as Record<string, unknown>;
    delete withoutPaths.paths;
    const pathlessSource = createPublicContractSource(withoutPaths);
    expect(pathlessSource.getPathItem("/v1/jobs")).toBeUndefined();
    expect(pathlessSource.getSchema("JobRef")).toBeDefined();

    const withoutComponents = clonedComponentDocument() as Record<string, unknown>;
    delete withoutComponents.components;
    const componentlessSource = createPublicContractSource(withoutComponents);
    expect(componentlessSource.getHeader("NmrApiTopology")).toBeUndefined();
    expect(componentlessSource.getParameter("ContentDigestHeader")).toBeUndefined();
    expect(componentlessSource.getSchema("JobRef")).toBeUndefined();
    expect(componentlessSource.getSecurityScheme("NmrSignature"))
      .toBeUndefined();

    const withoutSecurity = clonedComponentDocument() as Record<string, unknown>;
    delete withoutSecurity.security;
    expect(createPublicContractSource(withoutSecurity).security).toBeUndefined();

    for (const group of ["headers", "parameters", "schemas", "securitySchemes"] as const) {
      const document = clonedComponentDocument();
      delete document.components[group];
      const source = createPublicContractSource(document);
      expect(source.getPathItem("/v1/jobs")).toBeDefined();
      expect({
        headers: source.getHeader("NmrApiTopology"),
        parameters: source.getParameter("ContentDigestHeader"),
        schemas: source.getSchema("JobRef"),
        securitySchemes: source.getSecurityScheme("NmrSignature")
      }[group]).toBeUndefined();
    }
  });

  it("preserves unknown additions without making them GUI policy", () => {
    const document = clonedComponentDocument() as Record<string, unknown>;
    document["x-future-root"] = { enabled: true };
    const components = document.components as Record<string, unknown>;
    components.callbacks = { FutureCallback: { value: "ignored" } };

    const source = createPublicContractSource(document);
    expect(source.getPathItem("/v1/jobs")).toBeDefined();
    expect(source.getSchema("JobRef")).toBeDefined();
  });

  it("leaves missing named component requirements with their feature readers", () => {
    const document = clonedComponentDocument();
    delete (document.components as Record<string, unknown>).headers;
    const source = createPublicContractSource(document);

    expect(() => createNmrApiTopologyHeaderContract(source)).toThrow(
      "API contract NmrApiTopology header must publish a required string enum."
    );

    for (const missing of ["security", "securitySchemes"] as const) {
      const securityDocument = clonedComponentDocument();
      if (missing === "security") {
        delete (securityDocument as Partial<ComponentDocument>).security;
      } else {
        delete (securityDocument.components as Record<string, unknown>)
          .securitySchemes;
      }
      const securitySource = createPublicContractSource(securityDocument);
      expect(() => createAuthenticationVerificationOperation(securitySource))
        .toThrow(
          "API contract authentication-verification operation must remain an exact signed no-content boundary."
        );
    }
  });

  it("derives result-schema identifier constraints from the API contract", () => {
    for (const value of ["provider.result.v1", " leading", "trailing "]) {
      expect(isResultSchemaId(value)).toBe(true);
    }
    for (const value of ["", "nul\0value", "x".repeat(1025), 42]) {
      expect(isResultSchemaId(value)).toBe(false);
    }

    const document = clonedComponentDocument();
    const schema = componentSchema(document, "ResultSchemaId");
    const exclusion = schema?.not as Record<string, unknown> | undefined;
    if (schema === undefined || exclusion === undefined) {
      throw new Error("Missing ResultSchemaId exclusion test fixture.");
    }
    exclusion.pattern = "forbidden";
    const contract = readPublicStringExclusionContract(
      schema,
      "API contract ResultSchemaId"
    );
    expect(contract.excludes("allowed")).toBe(false);
    expect(contract.excludes("contains forbidden text")).toBe(true);
    expect(contract.excludes(42)).toBe(false);
    expect(contract.matches("allowed")).toBe(true);
    expect(contract.matches("contains forbidden text")).toBe(false);
    expect(contract.matches(42)).toBe(false);

    schema.pattern = "^allowed";
    expect(() =>
      readPublicStringExclusionContract(schema, "API contract ResultSchemaId")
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
          title: "Request authentication failed",
          type: "urn:nmr-api:problem:authentication-failed",
          instance: "urn:nmr-api:request:request-01HZX",
          request_id: "request:01HZX",
          code: "authentication_failed",
          detail: "The request could not be authenticated."
        })
      )
    ).toEqual({
      status: 401,
      title: "Request authentication failed",
      type: "urn:nmr-api:problem:authentication-failed",
      requestId: "request:01HZX",
      code: "authentication_failed",
      detail: "The request could not be authenticated."
    });
  });

  it("admits input Problems authoritatively only for their status class", () => {
    const inputProblem = {
      status: 400,
      title: "Bad request",
      type: "urn:nmr-api:problem:bad-request",
      instance: "urn:nmr-api:request:req-400",
      request_id: "req-400",
      code: "job_create_request_invalid",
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
      title: "Bad request",
      type: "urn:nmr-api:problem:bad-request",
      requestId: "req-400",
      code: "job_create_request_invalid",
      detail: "project_ref must identify a visible Project."
    });
    const wrongStatusClass = getJobCreateOperation().problemResponse.decode(
      403,
      "application/problem+json",
      JSON.stringify({ ...inputProblem, status: 403 })
    );
    expect(wrongStatusClass).toMatchObject({
      source: "informative-problem-json",
      problem: {
        status: 403,
        title: "Bad request"
      }
    });
    const contractInvalidDetail = getJobCreateOperation().problemResponse.decode(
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
    expect(getJobCreateOperation().problemResponse.decode(
      503,
      "application/problem+json",
      JSON.stringify({
        status: 503,
        title: "Unavailable",
        type: "urn:nmr-edge:problem:unavailable",
        extra: "not admitted"
      })
    ).source).toBe("informative-problem-json");
  });

  it.each([
    "job_list_request_invalid",
    "request_path_too_large"
  ])("does not authorize the foreign Problem code %s", (code) => {
    const decoded = getJobCreateOperation().problemResponse.decode(
      400,
      "application/problem+json",
      JSON.stringify({
        status: 400,
        title: "Bad request",
        type: "urn:nmr-api:problem:bad-request",
        instance: "urn:nmr-api:request:req-400",
        request_id: "req-400",
        code,
        detail: "The request could not be accepted."
      })
    );

    expect(decoded.source).toBe("informative-problem-json");
    expect(decoded.problem).not.toHaveProperty("code");
  });

  it("preserves admitted Problem text exactly as received", () => {
    expect(getJobCreateOperation().problemResponse.decode(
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

  it("admits an immutable Problem projection from inline route responses", () => {
    const document = clonedComponentDocument();
    const source = createPublicContractSource(document);
    const operation = source.getOperation("/v1/jobs", "post");
    if (operation === undefined) throw new Error("Missing Job-create operation.");
    const contract = createOperationProblemResponseContract(operation);
    expect(Object.isFrozen(contract)).toBe(true);
    expect(Object.isFrozen(source.getOperation("/v1/jobs", "post"))).toBe(true);
    const decoded = contract.decode(
        400,
        "application/problem+json",
        JSON.stringify({
          status: 400,
          title: "Bad request",
          type: "urn:nmr-api:problem:bad-request",
          instance: "urn:nmr-api:request:req-400",
          request_id: "req-400",
          code: "job_create_request_invalid",
          detail: "project_ref is invalid."
        })
      );
    expect(decoded).toMatchObject({
      source: "problem-json",
      problem: { title: "Bad request" }
    });
    expect(Object.isFrozen(decoded)).toBe(true);
    expect(Object.isFrozen(decoded.problem)).toBe(true);
  });

  it("fails closed when an injected inline Problem response is incomplete", () => {
    const document = clonedComponentDocument();
    const response = operationResponse(document, "/v1/jobs", "post", "500");
    delete response.headers;

    const source = createPublicContractSource(document);
    const operation = source.getOperation("/v1/jobs", "post");
    if (operation === undefined) throw new Error("Missing Job-create operation.");
    expect(() => createOperationProblemResponseContract(operation)).toThrow(
      "API contract Problem responses must keep their reviewed status-partitioned shapes."
    );
  });

  it("resolves shared response headers against the injected contract source", () => {
    const document = clonedComponentDocument();
    const header = document.components.headers.NmrApiTopology as {
      schema: { enum: unknown[] };
    };
    header.schema.enum = [];

    const source = createPublicContractSource(document);
    const operation = source.getOperation("/v1/jobs", "post");
    if (operation === undefined) throw new Error("Missing Job-create operation.");
    expect(() => createNmrApiTopologyResponseContract(operation, source))
      .toThrow("NmrApiTopology header must publish a required string enum");
  });

  it("derives topology values and declared response coverage from one operation", () => {
    const document = clonedComponentDocument();
    const header = document.components.headers.NmrApiTopology as {
      schema: { enum: unknown[] };
    };
    header.schema.enum = ["Blue"];
    const source = createPublicContractSource(document);
    const operation = source.getOperation("/v1/jobs", "post");
    if (operation === undefined) throw new Error("Missing Job-create operation.");

    const topology = createNmrApiTopologyResponseContract(operation, source);
    expect(topology.admits(201, "Blue")).toBe(true);
    expect(topology.admits(201, "blue")).toBe(false);
    const undeclaredStatus = [200, 201, 202, 204, 400, 401, 403, 404, 409, 422, 431, 500, 502, 503]
      .find((status) => !Object.hasOwn(operation.responses ?? {}, String(status)));
    if (undeclaredStatus === undefined) {
      throw new Error("The topology test needs one undeclared response status.");
    }
    expect(topology.admits(undeclaredStatus, null)).toBe(true);

    const response = operationResponse(document, "/v1/jobs", "post", "201");
    delete (response.headers as Record<string, unknown>)["Nmr-Api-Topology"];
    const driftedSource = createPublicContractSource(document);
    const driftedOperation = driftedSource.getOperation("/v1/jobs", "post");
    if (driftedOperation === undefined) {
      throw new Error("Missing drifted Job-create operation.");
    }
    expect(() => createNmrApiTopologyResponseContract(
      driftedOperation,
      driftedSource
    )).toThrow("publish NmrApiTopology on every declared response");

    const nonConcreteDocument = clonedComponentDocument();
    const nonConcreteRawOperation = contractOperation(
      nonConcreteDocument,
      "/v1/jobs",
      "post"
    );
    const responses = nonConcreteRawOperation.responses as Record<string, unknown>;
    responses.default = responses["500"];
    const nonConcreteSource = createPublicContractSource(nonConcreteDocument);
    const nonConcreteOperation = nonConcreteSource.getOperation("/v1/jobs", "post");
    if (nonConcreteOperation === undefined) {
      throw new Error("Missing non-concrete Job-create operation.");
    }
    expect(() => createNmrApiTopologyResponseContract(
      nonConcreteOperation,
      nonConcreteSource
    )).toThrow("must use concrete HTTP status codes");
  });

  it("accepts only bounded visible-ASCII Problem request identifiers", () => {
    const problem = (requestId: unknown) =>
      decodeProblem(
        500,
        "application/problem+json",
        JSON.stringify({
          status: 500,
          title: "Internal server error",
          type: "urn:nmr-api:problem:internal-error",
          instance: "urn:nmr-api:request:failed",
          request_id: requestId,
          code: "internal_error",
          detail: "The request could not be completed."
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
      request_id: "req-403",
      code: "authorization_denied",
      detail: "The request is not authorized."
    };
    expect(
      getJobCreateOperation().problemResponse.decode(
        403,
        "application/problem+json",
        JSON.stringify(complete)
      ).source
    ).toBe("problem-json");
    for (const drift of [
      { ...complete, status: 404 },
      { ...complete, instance: undefined },
      { ...complete, request_id: undefined },
      { ...complete, detail: undefined },
      { ...complete, code: undefined },
      { ...complete, extra: true },
      { ...complete, code: "unexpected_code" }
    ]) {
      expect(
        getJobCreateOperation().problemResponse.decode(
          403,
          "application/problem+json",
          JSON.stringify(drift)
        ).source
      ).not.toBe("problem-json");
    }
  });
});

type ComponentDocument = {
  openapi: "3.1.1";
  paths: Record<string, unknown>;
  security: readonly unknown[];
  components: {
    headers: Record<string, unknown>;
    parameters: Record<string, unknown>;
    schemas: Record<string, unknown>;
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

function contractOperation(
  document: ComponentDocument,
  path: string,
  method: "get" | "patch" | "post" | "put"
): Record<string, unknown> {
  const pathItem = document.paths[path] as Record<string, unknown>;
  const operation = pathItem[method];
  if (typeof operation !== "object" || operation === null) {
    throw new Error(`Missing ${method.toUpperCase()} ${path} fixture.`);
  }
  return operation as Record<string, unknown>;
}

function operationResponse(
  document: ComponentDocument,
  path: string,
  method: "get" | "patch" | "post" | "put",
  status: string
): Record<string, unknown> {
  const pathItem = document.paths[path] as Record<string, unknown>;
  const operation = pathItem[method] as Record<string, unknown>;
  const responses = operation.responses as Record<string, unknown>;
  const response = responses[status];
  if (typeof response !== "object" || response === null) {
    throw new Error(`Missing ${method.toUpperCase()} ${path} ${status} fixture.`);
  }
  return response as Record<string, unknown>;
}

function clonedComponentDocument(): ComponentDocument {
  return clonePublicApiContractSnapshot() as ComponentDocument;
}
