import { expect, it } from "vitest";

import {
  problemSummary,
  readProblemSummary
} from "../../../src/api/problem-response";
import { UPLOAD_CREATE_OPERATION } from "../../../src/api/upload-transfer-api";
import { publicProblemBody } from "../helpers/public-problem-response";

const PROBLEM_CONTENT_TYPE = "application/problem+json";

it.each([
  "urn:nmr-api:problem:mutation-outcome-unconfirmed",
  "urn:nmr-api:problem:service-unavailable"
])("decodes each generated Problem alternative at the same status: %s", (type) => {
  const body = publicProblemBody(UPLOAD_CREATE_OPERATION, 503, { type });

  expect(UPLOAD_CREATE_OPERATION.problemResponse.decode(
    503,
    PROBLEM_CONTENT_TYPE,
    JSON.stringify(body)
  )).toMatchObject({
    source: "problem-json",
    problem: { status: 503, type, title: body.title, detail: body.detail }
  });
});

it("does not promote a well-formed explanation that fails the generated operation schema", () => {
  const body = publicProblemBody(UPLOAD_CREATE_OPERATION, 503, {
    type: "urn:nmr-api:problem:service-unavailable"
  });

  expect(UPLOAD_CREATE_OPERATION.problemResponse.decode(
    503,
    PROBLEM_CONTENT_TYPE,
    JSON.stringify({ ...body, title: "Changed intermediary title" })
  )).toMatchObject({
    source: "informative-problem-json",
    problem: { title: "Changed intermediary title" }
  });
});

it.each([
  ["duplicate object member", '{"status":503,"status":503}'],
  ["non-Problem media type", JSON.stringify({ status: 503, title: "Proxy failure" })],
  ["non-JSON body", "<h1>Proxy failure</h1>"]
])("falls back for %s", (name, bodyText) => {
  const contentType = name === "non-Problem media type"
    ? "application/json"
    : PROBLEM_CONTENT_TYPE;

  expect(UPLOAD_CREATE_OPERATION.problemResponse.decode(
    503,
    contentType,
    bodyText
  )).toEqual({
    source: "fallback",
    problem: { status: 503, title: "HTTP 503" }
  });
});

it("summarizes the API explanation without inventing a status-based cause", () => {
  const body = publicProblemBody(UPLOAD_CREATE_OPERATION, 503, {
    type: "urn:nmr-api:problem:service-unavailable"
  });
  const decoded = UPLOAD_CREATE_OPERATION.problemResponse.decode(
    503,
    PROBLEM_CONTENT_TYPE,
    JSON.stringify(body)
  );

  expect(problemSummary(decoded.problem)).toBe(`${body.title}: ${body.detail}`);
  expect(readProblemSummary({ problem: decoded.problem, retryAfterMs: 1500 }))
    .toBe(`${body.title}: ${body.detail} Wait at least 2 seconds before retrying.`);
});
