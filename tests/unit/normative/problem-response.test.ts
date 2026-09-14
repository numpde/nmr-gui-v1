import { expect, it } from "vitest";
import { createOperationProblemResponseContract } from "../../../src/api/problem-response";
import { requirePublicApiOperation } from "../../../src/api/public-contract-source";

type ResponseShape = { content: { "application/problem+json": { schema: {
  properties: Record<string, { const: string | number }>;
} | { oneOf: unknown[] } } } };

function variants() {
  const operation = structuredClone(requirePublicApiOperation("/v1/uploads", "post"));
  const responses = operation.responses as Record<string, ResponseShape>;
  const base = responses["503"]!.content["application/problem+json"].schema;
  if (!("properties" in base)) throw new Error("Expected the pre-migration inline fixture.");
  const uncertain = structuredClone(base);
  uncertain.properties.type = { const: "urn:nmr-api:problem:mutation-outcome-unconfirmed" };
  uncertain.properties.title = { const: "Mutation outcome unconfirmed" };
  return { operation, responses, base, uncertain };
}

it.each([false, true])("admits distinct problem meanings at one status regardless of branch order (%s)", reversed => {
  const { operation, responses, base, uncertain } = variants();
  const branches = reversed ? [uncertain, base] : [base, uncertain];
  responses["503"]!.content["application/problem+json"].schema = { oneOf: branches };
  const contract = createOperationProblemResponseContract(operation);
  for (const branch of branches) {
    const body = { status: 503, type: branch.properties.type!.const,
      title: branch.properties.title!.const, request_id: "request-branch", instance: "/v1/uploads" };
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
