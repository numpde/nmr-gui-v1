import { expect, it } from "vitest";

import { operation as jobCreate } from "../../../src/generated/nmr-api/operation-jobCreate";
import { validateProblemRequestId } from "../../../src/generated/nmr-api/validator-validateProblemRequestId.js";

const badRequest = {
  type: "urn:nmr-api:problem:bad-request",
  title: "Bad request",
  status: 400,
  instance: "/v1/jobs",
  request_id: "request-1",
  code: "job_create_request_invalid",
  detail: "The request is invalid."
};

it("validates exact status-specific Problem bodies", () => {
  const validate = jobCreate.problems.find(({ status }) => status === 400)?.validate;

  expect(validate?.(badRequest)).toBe(true);
  expect(validate?.({ ...badRequest, status: 409 })).toBe(false);
  expect(validate?.({ ...badRequest, unexpected: true })).toBe(false);
  expect(validate?.({ ...badRequest, detail: undefined })).toBe(false);
});

it("shares the generated request ID contract", () => {
  expect(validateProblemRequestId("request-1")).toBe(true);
  expect(validateProblemRequestId("request 1")).toBe(false);
  expect(validateProblemRequestId("x".repeat(129))).toBe(false);
});
