import { spawnSync } from "node:child_process";
import { expect, it } from "vitest";

function inspectContract(mutation = "") {
  const program = `
    import { readFileSync } from "node:fs";
    import { buildApiContractModel } from "/repo/app/scripts/api-contract-model.mjs";
    const document = JSON.parse(readFileSync(
      "/repo/api-contract/nmr_api_public.v1.json",
      "utf8"
    ));
    ${mutation}
    const model = buildApiContractModel(document);
    process.stdout.write(JSON.stringify(model.operations));
  `;
  return spawnSync(process.execPath, ["--input-type=module", "--eval", program], {
    encoding: "utf8"
  });
}

function inspectModel(mutation = "") {
  const program = `
    import { readFileSync } from "node:fs";
    import { buildApiContractModel } from "/repo/app/scripts/api-contract-model.mjs";
    const document = JSON.parse(readFileSync(
      "/repo/api-contract/nmr_api_public.v1.json",
      "utf8"
    ));
    ${mutation}
    process.stdout.write(JSON.stringify(buildApiContractModel(document)));
  `;
  return spawnSync(process.execPath, ["--input-type=module", "--eval", program], {
    encoding: "utf8"
  });
}

function inspectTypeProjection(mutation = "") {
  const program = `
    import { readFileSync } from "node:fs";
    import { projectOpenApiForTypeGeneration } from "/repo/app/scripts/api-contract-model.mjs";
    const document = JSON.parse(readFileSync(
      "/repo/api-contract/nmr_api_public.v1.json",
      "utf8"
    ));
    ${mutation}
    process.stdout.write(JSON.stringify(projectOpenApiForTypeGeneration(document)));
  `;
  return spawnSync(process.execPath, ["--input-type=module", "--eval", program], {
    encoding: "utf8"
  });
}

it("discovers every operation without a maintained operation inventory", () => {
  const result = inspectContract(`
    document.paths["/v1/future"] = {
      get: {
        ...structuredClone(document.paths["/v1/projects"].get),
        operationId: "futureRead"
      }
    };
  `);

  expect(result.status, result.stderr).toBe(0);
  const operations = JSON.parse(result.stdout) as Array<{ operationId: string }>;
  expect(operations).toHaveLength(30);
  expect(operations.map(({ operationId }) => operationId)).toContain("futureRead");
});

it("classifies empty, shared, and multi-status successes without endpoint exceptions", () => {
  const result = inspectContract();

  expect(result.status, result.stderr).toBe(0);
  const operations = JSON.parse(result.stdout) as Array<{
    operationId: string;
    successes: Array<{ status: number; kind: string; schemaName?: string }>;
  }>;
  expect(operations).toHaveLength(29);
  expect(operations.find(({ operationId }) => operationId === "authenticationVerify")?.successes)
    .toEqual([{ status: 204, kind: "empty" }]);
  expect(operations.find(({ operationId }) => operationId === "jobCreate")?.successes)
    .toEqual([
      { status: 200, kind: "json", schemaName: "JobCreateResponseV1" },
      { status: 201, kind: "json", schemaName: "JobCreateResponseV1" }
    ]);
  expect(operations.find(({ operationId }) => operationId === "jobProviderSelectionRead")
    ?.successes[0]?.schemaName).toBe("JobProviderSelectionResponseV1");
  expect(operations.find(({ operationId }) => operationId === "jobProviderSelectionUpdate")
    ?.successes[0]?.schemaName).toBe("JobProviderSelectionResponseV1");
});

it("permits different declared schemas at different success statuses", () => {
  const result = inspectContract(`
    document.paths["/v1/analysis-kinds"].get.responses[201] = {
      headers: structuredClone(
        document.paths["/v1/analysis-kinds"].get.responses[200].headers
      ),
      content: {
        "application/json": {
          schema: { $ref: "#/components/schemas/ProjectListResponseV1" }
        }
      }
    };
    delete document.paths["/v1/analysis-kinds"].get["x-nmr-response-schema-id"];
  `);

  expect(result.status, result.stderr).toBe(0);
  const operation = (JSON.parse(result.stdout) as Array<{ operationId: string; successes: unknown[] }>)
    .find(({ operationId }) => operationId === "analysisKindList");
  expect(operation?.successes).toHaveLength(2);
});

it("rejects a duplicate operation identity with its concrete path", () => {
  const result = inspectContract(`
    document.paths["/v1/future"] = {
      get: {
        ...structuredClone(document.paths["/v1/projects"].get),
        operationId: "projectList"
      }
    };
  `);

  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain("OpenAPI snapshot repeats operationId projectList");
});

it("rejects an unsupported success representation with operation and status", () => {
  const result = inspectContract(`
    document.paths["/v1/projects"].get.responses[200].content = {
      "application/octet-stream": { schema: { type: "string", format: "binary" } }
    };
  `);

  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain(
    "projectList 200 success response has unsupported media types: application/octet-stream"
  );
});

it("rejects an unknown contract assertion anywhere in a reachable schema", () => {
  const result = inspectContract(`
    document.components.schemas.JobSpecificationV1
      ["x-nmr-unimplemented"] = true;
  `);

  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain(
    "JobSpecificationV1 contains unsupported contract assertion x-nmr-unimplemented"
  );
});

it("rejects a UTF-8 byte assertion on a non-string schema", () => {
  const result = inspectContract(`
    document.components.schemas.AnalysisKindListResponseV1
      .properties.analysis_kinds["x-nmr-max-utf8-bytes"] = 256;
  `);

  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain("invalid x-nmr-max-utf8-bytes assertion");
});

it("preserves ref sibling constraints for generated types at every schema depth", () => {
  const result = inspectTypeProjection(`
    document.components.schemas.FutureBase = {
      type: "object", properties: { base: { type: "string" } }, required: ["base"]
    };
    document.components.schemas.FutureDerived = {
      $ref: "#/components/schemas/FutureBase",
      properties: {
        kind: { const: "future", type: "string" },
        nested: {
          type: "array",
          items: {
            $ref: "#/components/schemas/FutureBase",
            properties: { child: { type: "boolean" } },
            required: ["child"]
          }
        }
      },
      required: ["kind", "nested"],
      unevaluatedProperties: false
    };
  `);

  expect(result.status, result.stderr).toBe(0);
  const document = JSON.parse(result.stdout);
  const derived = document.components.schemas.FutureDerived;
  expect(derived).toEqual({
    allOf: [{ $ref: "#/components/schemas/FutureBase" }],
    properties: {
      kind: { const: "future", type: "string" },
      nested: {
        type: "array",
        items: {
          allOf: [{ $ref: "#/components/schemas/FutureBase" }],
          properties: { child: { type: "boolean" } },
          required: ["child"]
        }
      }
    },
    required: ["kind", "nested"],
    unevaluatedProperties: false
  });
});

it("requires generated component names to be safe module and export identities", () => {
  const result = inspectContract(`
    document.components.schemas["unsafe/name"] = { type: "string" };
  `);

  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain("unsafe component schema name unsafe/name");
});

it("generates transport evidence and exact Problem validators for every operation", () => {
  const result = inspectModel();

  expect(result.status, result.stderr).toBe(0);
  const model = JSON.parse(result.stdout);
  expect(model.root.topology).toEqual({
    headerName: "Nmr-Api-Topology",
    values: ["dev-local", "dev", "web"]
  });
  expect(model.root.problem).toMatchObject({
    cacheControl: "no-store",
    contentType: "application/problem+json",
    requestId: { type: "string", minLength: 1, maxLength: 128 },
    detail: { type: "string", minLength: 1, maxLength: 1024 }
  });
  expect(model.inlineValidatorSchemas).toHaveProperty("validateProblemRequestId");
  for (const operation of model.operations) {
    expect(operation.routeName).toMatch(/^[a-z][a-z0-9_]*$/);
    expect(operation.requiresNmrHttpSignatures).toBe(true);
    expect(operation.topology.requiredStatuses).not.toHaveLength(0);
    expect(operation.problems).not.toHaveLength(0);
    expect(operation.problems.every(({ validatorExportName }: { validatorExportName: string }) =>
      model.inlineValidatorSchemas[validatorExportName] !== undefined
    )).toBe(true);
  }
});

it.each([
  ["root", `document["x-nmr-future-root"] = true;`, "OpenAPI root"],
  [
    "operation",
    `document.paths["/v1/projects"].get["x-nmr-future-operation"] = true;`,
    "projectList operation"
  ]
])("rejects an unknown %s contract extension", (_scope, mutation, owner) => {
  const result = inspectModel(mutation);

  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain(`${owner} contains unsupported contract assertion`);
});
