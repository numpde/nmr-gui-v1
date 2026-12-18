import { describe, expect, it } from "vitest";

import { discoveryFailureFromResult } from "../../../src/features/workspace/discovery-failure";
import { redactedReadFailureMessage } from "../../../src/features/workspace/signed-read-failure-message";

describe("signed read failure message policy", () => {
  it.each([
    { status: "network-error" },
    { status: "timeout" },
    { status: "response-too-large", httpStatus: 200 }
  ] as const)("redacts $status without mutating the secret inventory", failure => {
    const secrets = ["secret-job"];
    const result = { ...failure, message: "Cannot load secret-job" };
    const expectedMessage = "Cannot load [redacted]";
    expect(redactedReadFailureMessage(result, secrets)).toBe(expectedMessage);
    expect(discoveryFailureFromResult(result, secrets)).toEqual({ ...failure, message: expectedMessage });
    expect(secrets).toEqual(["secret-job"]);
  });

  it.each([
    { status: "problem", httpStatus: 403, problemSource: "problem-json", contractIssues: ["request-id"] },
    { status: "authentication-failure", httpStatus: 401, problemSource: "problem-json" },
    { status: "malformed-success", httpStatus: 200 }
  ] as const)("keeps the status and redacts the $status summary", failure => {
    const { status, httpStatus } = failure;
    const result = { ...failure, problem: {
      status: httpStatus, title: "Cannot load secret-job", detail: "Check secret-job", requestId: "private-id"
    } };
    const expectedTitle = "Cannot load [redacted]: Check [redacted]";
    expect(redactedReadFailureMessage(result, ["secret-job"])).toBe(`${expectedTitle} (${httpStatus})`);
    expect(discoveryFailureFromResult(result, ["secret-job"])).toEqual({ status, httpStatus, title: expectedTitle });
  });

  it("redacts a processing failure before showing the signed read message", () => {
    const result = { status: "response-processing-failure", httpStatus: 200, message: "Invalid secret-job" } as const;
    expect(redactedReadFailureMessage(result, ["secret-job"])).toBe("Invalid [redacted]");
  });
});
