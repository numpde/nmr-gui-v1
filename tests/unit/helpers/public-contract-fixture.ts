import { readApiContract } from "../../../scripts/api-contract-inputs.mjs";

import type { ApiMethod, ApiOperation } from "../../../src/api/public-operation-contract";

const snapshot = readApiContract("public");

type JsonObject = Record<string, unknown>;

/** Read raw OpenAPI only in tests that need to synthesize declared wire examples. */
export function publicContractOperation(
  operation: Pick<ApiOperation<ApiMethod>, "method" | "pathTemplate">
): JsonObject {
  const path = (snapshot.paths as JsonObject)[operation.pathTemplate];
  const candidate = isObject(path)
    ? path[operation.method.toLowerCase()]
    : undefined;
  if (!isObject(candidate)) {
    throw new Error(
      `Missing ${operation.method} ${operation.pathTemplate} contract fixture.`
    );
  }
  return candidate;
}

export function publicContractProblemStatuses(
  operation: Pick<ApiOperation<ApiMethod>, "method" | "pathTemplate">
): number[] {
  const responses = publicContractOperation(operation).responses;
  if (!isObject(responses)) {
    throw new Error(`Missing ${operation.method} ${operation.pathTemplate} responses fixture.`);
  }
  return Object.entries(responses)
    .filter(([, response]) => isObject(response) && isObject(response.content) &&
      "application/problem+json" in response.content)
    .map(([status]) => Number(status));
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
