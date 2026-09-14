import { publicProblemBody } from "../helpers/public-problem-response";
import { expect, it } from "vitest";
import { problemSummary, readProblemSummary, createOperationProblemResponseContract } from "../../../src/api/problem-response";
import { PUBLIC_CONTRACT_SOURCE, requirePublicApiOperation } from "../../../src/api/public-contract-source";

type InlineSchema = { properties: Record<string, { const: string | number; enum?: string[] }> };
type ResponseShape = { content: { "application/problem+json": { schema: InlineSchema | { oneOf: InlineSchema[] } } } };

function variants() {
  const operation = structuredClone(requirePublicApiOperation("/v1/uploads", "post"));
  const responses = operation.responses as Record<string, ResponseShape>;
  const schema = responses["503"]!.content["application/problem+json"].schema;
  if (!("oneOf" in schema)) throw new Error("Expected distinct mutation Problem types.");
  const base = schema.oneOf.find(branch => branch.properties.type!.const === "urn:nmr-api:problem:service-unavailable")!;
  const uncertain = schema.oneOf.find(branch => branch.properties.type!.const === "urn:nmr-api:problem:mutation-outcome-unconfirmed")!;
  return { operation, responses, base, uncertain };
}

it.each([false, true])("admits distinct problem meanings at one status regardless of branch order (%s)", reversed => {
  const { operation, responses, base, uncertain } = variants();
  const branches = reversed ? [uncertain, base] : [base, uncertain];
  responses["503"]!.content["application/problem+json"].schema = { oneOf: branches };
  const contract = createOperationProblemResponseContract(operation);
  for (const branch of branches) {
    const body = { status: 503, type: branch.properties.type!.const,
      title: branch.properties.title!.const, request_id: "request-branch", instance: "/v1/uploads",
      code: branch.properties.code!.enum![0], detail: "The request could not be completed." };
    expect(contract.decode(503, "application/problem+json", JSON.stringify(body)))
      .toMatchObject({ source: "problem-json", problem: { type: body.type } });
    expect(contract.decode(503, "application/problem+json", JSON.stringify({ ...body, title: (branch === base ? uncertain : base).properties.title!.const })).source)
      .not.toBe("problem-json");
  }
});

it.each(["duplicate", "wrong-status", "empty"])("refuses ambiguous or invalid problem alternatives: %s", invalid => {
  const { operation, responses, base, uncertain } = variants();
  uncertain.properties.status = { const: 500 };
  responses["503"]!.content["application/problem+json"].schema = {
    oneOf: invalid === "empty" ? [] : invalid === "duplicate" ? [base, base] : [base, uncertain]
  };
  expect(() => createOperationProblemResponseContract(operation)).toThrow();
});

function detailVariants() {
  const operation = structuredClone(requirePublicApiOperation("/v1/uploads", "post"));
  const responses = operation.responses as Record<string, ResponseShape>;
  const schema = responses["400"]!.content["application/problem+json"].schema;
  if (!("properties" in schema)) throw new Error("Expected an inline input Problem.");
  const codes = (schema.properties.code as unknown as { enum: string[] }).enum;
  const fixedCode = codes[0]!;
  const detail = "This attempt was refused before the operation started.";
  const variable = { properties: { code: { enum: codes.slice(1) } } };
  const fixed = { required: ["code", "detail"], properties: { code: { const: fixedCode }, detail: { const: detail } } };
  const branches = [variable, fixed];
  Object.assign(schema, { oneOf: branches });
  const body = { status: 400, type: schema.properties.type!.const, title: schema.properties.title!.const,
    request_id: "request-detail", instance: "/v1/uploads", code: fixedCode, detail };
  return { operation, body, codes, variable, fixed, branches };
}

it.each(["fixed", "variable", "wrong-detail"])("preserves code-specific detail constraints: %s", variant => {
  const { operation, body, codes } = detailVariants();
  if (variant === "variable") body.code = codes[1]!;
  if (variant !== "fixed") body.detail = "A different explanation.";
  const decoded = createOperationProblemResponseContract(operation).decode(400, "application/problem+json", JSON.stringify(body));
  expect(decoded.source).toBe(variant === "wrong-detail" ? "informative-problem-json" : "problem-json");
  expect(decoded.problem.detail).toBe(body.detail);
});

it("does not widen a code set narrowed by detail alternatives", () => {
  const { operation, body, variable, branches } = detailVariants();
  body.code = variable.properties.code.enum[0]!;
  branches.shift();
  const decoded = createOperationProblemResponseContract(operation).decode(400, "application/problem+json", JSON.stringify(body));
  expect(decoded.source).not.toBe("problem-json");
});

it.each(["overlap", "extra-assertion"])("refuses overlapping or unsupported detail constraints: %s", invalid => {
  const { operation, body, variable, fixed } = detailVariants();
  if (invalid === "overlap") variable.properties.code.enum.push(body.code);
  if (invalid === "extra-assertion") Object.assign(fixed, { additionalProperties: false });
  expect(() => createOperationProblemResponseContract(operation)).toThrow();
});

it.each(["Explanation of the response.", 42])("admits only textual Problem description annotations: %s", description => {
  const { operation, body } = detailVariants();
  const responses = operation.responses as Record<string, ResponseShape>;
  Object.assign(responses["400"]!.content["application/problem+json"].schema, { description });
  if (typeof description !== "string") {
    expect(() => createOperationProblemResponseContract(operation)).toThrow();
  } else {
    expect(createOperationProblemResponseContract(operation).decode(400, "application/problem+json", JSON.stringify(body)).source)
      .toBe("problem-json");
  }
});

function conditionalUpload() {
  const { operation, body, codes } = detailVariants();
  const responses = operation.responses as Record<string, ResponseShape>;
  const schema = responses["400"]!.content["application/problem+json"].schema;
  if (!("properties" in schema)) throw new Error("Expected an inline Problem.");
  Object.assign(schema.properties, { upload_ref: PUBLIC_CONTRACT_SOURCE.getSchema("UploadRef") });
  const rule = { if: { properties: { code: { enum: [body.code] } } },
    then: { required: ["upload_ref"] }, else: { not: { required: ["upload_ref"] } } };
  Object.assign(schema, { allOf: [rule] });
  return { operation, body, codes, rule };
}

it.each(["required-valid", "required-missing", "required-invalid", "forbidden-absent", "forbidden-present"])(
  "enforces conditional disclosed upload references: %s", variant => {
    const { operation, body, codes } = conditionalUpload();
    if (variant.startsWith("forbidden")) body.code = codes[1]!;
    const uploadRef = `upload:sha256:${"a".repeat(64)}`;
    const present = !["required-missing", "forbidden-absent"].includes(variant);
    const response = { ...body, ...(present ? { upload_ref: variant === "required-invalid" ? "invalid" : uploadRef } : {}) };
    const decoded = createOperationProblemResponseContract(operation).decode(400, "application/problem+json", JSON.stringify(response));
    expect(decoded.source).toBe(["required-valid", "forbidden-absent"].includes(variant) ? "problem-json" : "informative-problem-json");
    expect(decoded.problem).toEqual(expect.objectContaining(variant === "required-valid" ? { uploadRef } : {}));
    if (variant !== "required-valid") expect(decoded.problem).not.toHaveProperty("uploadRef");
  }
);

it("refuses unsupported conditional upload assertions", () => {
  const { operation, rule } = conditionalUpload();
  Object.assign(rule.then, { additionalProperties: false });
  expect(() => createOperationProblemResponseContract(operation)).toThrow();
});

it("summarizes distinct disclosed causes without appending a status-based explanation", () => {
  const { operation, base, uncertain } = variants();
  for (const schema of [base, uncertain]) {
    const body = publicProblemBody(operation, 503, { type: String(schema.properties.type!.const) });
    const decoded = createOperationProblemResponseContract(operation).decode(503, "application/problem+json", JSON.stringify(body));
    expect(problemSummary(decoded.problem)).toBe(`${body.title}: ${body.detail}`);
    expect(readProblemSummary({ problem: decoded.problem, retryAfterMs: 1500 }))
      .toBe(`${body.title}: ${body.detail} Wait at least 2 seconds before retrying.`);
  }
});
