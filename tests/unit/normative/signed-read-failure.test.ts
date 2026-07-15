import { describe, expect, it } from "vitest";

import {
  mapSignedReadFailure,
  type SignedReadFailureMessages
} from "../../../src/api/signed-read-failure";

const MESSAGES = {
  malformedResponseTitle: "Malformed read response",
  timeout: "Read timed out.",
  responseTooLarge: "Read response was too large.",
  networkError: "Read failed."
} satisfies SignedReadFailureMessages;

describe("signed read failure mapping", () => {
  it("owns non-response transport outcomes and public copy", () => {
    expect(
      mapSignedReadFailure(
        { kind: "malformed-response", httpStatus: 200, reason: "content-type" },
        MESSAGES
      )
    ).toEqual({
      status: "malformed-success",
      httpStatus: 200,
      problem: { status: 200, title: "Malformed read response" }
    });
    expect(mapSignedReadFailure({ kind: "timeout" }, MESSAGES)).toEqual({
      status: "timeout",
      message: "Read timed out."
    });
    expect(
      mapSignedReadFailure(
        { kind: "response-too-large", httpStatus: 200 },
        MESSAGES
      )
    ).toEqual({
      status: "response-too-large",
      httpStatus: 200,
      message: "Read response was too large."
    });
    expect(
      mapSignedReadFailure(
        { kind: "network-error", message: "private transport detail" },
        MESSAGES
      )
    ).toEqual({ status: "network-error", message: "Read failed." });
  });

  it("classifies only authentication Problems and preserves evidence", () => {
    const problem = (httpStatus: number) => ({
      kind: "problem" as const,
      httpStatus,
      problem: {
        status: httpStatus,
        title: "Denied",
        requestId: "request:one"
      },
      contractIssues: ["cache-control" as const]
    });

    expect(mapSignedReadFailure(problem(401), MESSAGES)).toEqual({
      status: "authentication-failure",
      httpStatus: 401,
      problem: problem(401).problem,
      contractIssues: ["cache-control"]
    });
    expect(mapSignedReadFailure(problem(403), MESSAGES)).toEqual({
      status: "problem",
      httpStatus: 403,
      problem: problem(403).problem,
      contractIssues: ["cache-control"]
    });
    expect(mapSignedReadFailure(problem(503), MESSAGES)).toEqual({
      status: "problem",
      httpStatus: 503,
      problem: problem(503).problem,
      contractIssues: ["cache-control"]
    });
  });
});
