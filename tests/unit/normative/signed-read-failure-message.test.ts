import { describe, expect, it } from "vitest";

import { redactedReadFailureMessage } from "../../../src/features/workspace/signed-read-failure-message";

describe("signed read failure message policy", () => {
  it("redacts a returned message without mutating the secret inventory", () => {
    const secrets = ["secret-job"];
    const result = {
      status: "network-error" as const,
      message: "secret-job could not be reached"
    };

    expect(redactedReadFailureMessage(result, secrets)).not.toContain("secret-job");
    expect(secrets).toEqual(["secret-job"]);
  });

  it("includes the HTTP status when a Problem supplies the summary", () => {
    const result = {
      status: "problem" as const,
      httpStatus: 403,
      problem: { status: 403, title: "secret-job denied" },
      problemSource: "problem-json" as const,
      contractIssues: [] as const
    };

    const message = redactedReadFailureMessage(result, ["secret-job"]);
    expect(message).toContain("[redacted] denied");
    expect(message).toContain("(403)");
  });
});
