import { describe, expect, it } from "vitest";

import {
  PUBLIC_CONTRACT_SOURCE,
  type PublicApiMethod
} from "../../../src/api/public-contract-source";
import { isStandardJsonSuccessResponse } from "../../../src/api/standard-json-response";

type JsonObject = Record<string, unknown>;

const STANDARD_JSON_SUCCESSES = [
  ["get", "/v1/projects", "200", "ProjectListResponseV1"],
  ["get", "/v1/analysis-kinds", "200", "AnalysisKindListResponseV1"],
  ["get", "/v1/jobs", "200", "JobListResponseV1"],
  ["get", "/v1/jobs/{job_ref}", "200", "JobReadResponseV1"],
  ["post", "/v1/jobs", "200", "JobCreateResponseV1"],
  ["post", "/v1/jobs", "201", "JobCreateResponseV1"],
  [
    "get",
    "/v1/jobs/{job_ref}/analysis-results",
    "200",
    "JobAnalysisResultListResponseV1"
  ],
  [
    "get",
    "/v1/jobs/{job_ref}/analysis-results/{analysis_result_ref}",
    "200",
    "JobAnalysisResultReadResponseV1"
  ]
] as const;

describe("reviewed JSON success response shape", () => {
  it.each(STANDARD_JSON_SUCCESSES)(
    "admits %s %s %s as the exact response for %s",
    (method, path, status, schemaName) => {
      expect(
        isStandardJsonSuccessResponse(
          response(method, path, status),
          schemaName
        )
      ).toBe(true);
    }
  );

  it.each(STANDARD_JSON_SUCCESSES)(
    "rejects missing no-store policy for %s %s %s",
    (method, path, status, schemaName) => {
      const candidate = response(method, path, status);
      delete headers(candidate)["Cache-Control"];

      expect(isStandardJsonSuccessResponse(candidate, schemaName)).toBe(false);
    }
  );

  it.each(STANDARD_JSON_SUCCESSES)(
    "rejects changed no-store policy for %s %s %s",
    (method, path, status, schemaName) => {
      const candidate = response(method, path, status);
      cacheControlSchema(candidate).const = "private";

      expect(isStandardJsonSuccessResponse(candidate, schemaName)).toBe(false);
    }
  );

  it("rejects unreviewed headers", () => {
    const candidate = response("get", "/v1/projects", "200");
    headers(candidate).ETag = { schema: { type: "string" } };

    expect(
      isStandardJsonSuccessResponse(candidate, "ProjectListResponseV1")
    ).toBe(false);
  });

  it("rejects unreviewed media types", () => {
    const candidate = response("get", "/v1/projects", "200");
    const content = candidate.content as JsonObject;
    content["application/problem+json"] = content["application/json"];

    expect(
      isStandardJsonSuccessResponse(candidate, "ProjectListResponseV1")
    ).toBe(false);
  });

  it("rejects assertions beside the response schema reference", () => {
    const candidate = response("get", "/v1/projects", "200");
    const content = candidate.content as JsonObject;
    const jsonContent = content["application/json"] as JsonObject;
    const schema = jsonContent.schema as JsonObject;
    schema.const = null;

    expect(
      isStandardJsonSuccessResponse(candidate, "ProjectListResponseV1")
    ).toBe(false);
  });
});

function response(
  method: PublicApiMethod,
  path: string,
  status: string
): JsonObject {
  const operation = PUBLIC_CONTRACT_SOURCE.getOperation(path, method);
  const responses = operation?.responses;
  if (typeof responses !== "object" || responses === null) {
    throw new Error(`Missing ${method.toUpperCase()} ${path} responses fixture.`);
  }
  const candidate = (responses as JsonObject)[status];
  if (typeof candidate !== "object" || candidate === null) {
    throw new Error(`Missing ${method.toUpperCase()} ${path} ${status} fixture.`);
  }
  return structuredClone(candidate) as JsonObject;
}

function headers(response: JsonObject): JsonObject {
  return response.headers as JsonObject;
}

function cacheControlSchema(response: JsonObject): JsonObject {
  return (headers(response)["Cache-Control"] as JsonObject).schema as JsonObject;
}
