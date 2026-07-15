import { describe, expect, it } from "vitest";

import apiContract from "../../../../api-contract/nmr_api_public.v1.json";
import {
  getAnalysisKindListOperation,
  getJobAnalysisResultListOperation,
  getJobAnalysisResultReadOperation,
  getJobCreateOperation,
  getJobListOperation,
  getJobReadOperation,
  getProjectListOperation
} from "../../../src/api/contract";

type JsonObject = Record<string, unknown>;

const STANDARD_JSON_SUCCESSES = [
  ["GET", "/v1/projects", "200", getProjectListOperation],
  ["GET", "/v1/analysis-kinds", "200", getAnalysisKindListOperation],
  ["GET", "/v1/jobs", "200", getJobListOperation],
  ["GET", "/v1/jobs/{job_ref}", "200", getJobReadOperation],
  ["POST", "/v1/jobs", "200", getJobCreateOperation],
  ["POST", "/v1/jobs", "201", getJobCreateOperation],
  [
    "GET",
    "/v1/jobs/{job_ref}/analysis-results",
    "200",
    getJobAnalysisResultListOperation
  ],
  [
    "GET",
    "/v1/jobs/{job_ref}/analysis-results/{analysis_result_ref}",
    "200",
    getJobAnalysisResultReadOperation
  ]
] as const;

describe.sequential("reviewed JSON success response shape", () => {
  it.each(STANDARD_JSON_SUCCESSES)(
    "rejects missing no-store policy for %s %s %s",
    (method, path, status, getOperation) => {
      const headers = responseHeaders(method, path, status);
      const cacheControl = headers["Cache-Control"];
      delete headers["Cache-Control"];
      try {
        expect(() => getOperation()).toThrow();
      } finally {
        headers["Cache-Control"] = cacheControl;
      }
    }
  );

  it.each(STANDARD_JSON_SUCCESSES)(
    "rejects changed no-store policy for %s %s %s",
    (method, path, status, getOperation) => {
      const schema = cacheControlSchema(method, path, status);
      const original = schema.const;
      schema.const = "private";
      try {
        expect(() => getOperation()).toThrow();
      } finally {
        schema.const = original;
      }
    }
  );

  it("rejects unreviewed headers on a standard JSON success", () => {
    const headers = responseHeaders("GET", "/v1/projects", "200");
    headers.ETag = { schema: { type: "string" } };
    try {
      expect(() => getProjectListOperation()).toThrow();
    } finally {
      delete headers.ETag;
    }
  });

  it("rejects unreviewed media types on a standard JSON success", () => {
    const content = responseContent("GET", "/v1/projects", "200");
    content["application/problem+json"] = content["application/json"];
    try {
      expect(() => getProjectListOperation()).toThrow();
    } finally {
      delete content["application/problem+json"];
    }
  });
});

function responseHeaders(
  method: string,
  path: string,
  status: string
): JsonObject {
  const response = operation(method, path).responses as JsonObject;
  return (response[status] as JsonObject).headers as JsonObject;
}

function cacheControlSchema(
  method: string,
  path: string,
  status: string
): JsonObject {
  const cacheControl = responseHeaders(method, path, status)[
    "Cache-Control"
  ] as JsonObject;
  return cacheControl.schema as JsonObject;
}

function responseContent(
  method: string,
  path: string,
  status: string
): JsonObject {
  const responses = operation(method, path).responses as JsonObject;
  return (responses[status] as JsonObject).content as JsonObject;
}

function operation(method: string, path: string): JsonObject {
  const paths = apiContract.paths as JsonObject;
  return (paths[path] as JsonObject)[method.toLowerCase()] as JsonObject;
}
