import { describe, expect, it } from "vitest";

import {
  mapSignedReadFailure,
  type SignedReadFailureMessages
} from "../../../src/api/signed-read-failure";
import type { ProblemResponseContractIssue } from "../../../src/api/problem-response";

const MESSAGES = {
  malformedResponseTitle: "Malformed read response",
  timeout: "Read timed out.",
  responseTooLarge: "Read response was too large.",
  networkError: "Read failed."
} satisfies SignedReadFailureMessages;

describe("signed read failure mapping", () => {
  it("retains the server retry delay through read failure mapping", () => {
    expect(mapSignedReadFailure({
      kind: "problem", httpStatus: 503, problemSource: "fallback",
      problem: { status: 503, title: "HTTP 503" }, retryAfterMs: 7000
    }, MESSAGES)).toMatchObject({ status: "problem", retryAfterMs: 7000 });
  });

  it("owns non-response transport outcomes and public copy", () => {
    const outcomes = [
      mapSignedReadFailure(
        { kind: "malformed-response", httpStatus: 200, reason: "content-type" },
        MESSAGES
      ),
      mapSignedReadFailure({ kind: "timeout" }, MESSAGES),
      mapSignedReadFailure(
        { kind: "response-too-large", httpStatus: 200 },
        MESSAGES
      ),
      mapSignedReadFailure({ kind: "network-error" }, MESSAGES)
    ];
    expect(outcomes[0]).toEqual({
      status: "malformed-success",
      httpStatus: 200,
      problem: { status: 200, title: "Malformed read response" }
    });
    expect(outcomes[1]).toEqual({
      status: "timeout",
      message: "Read timed out."
    });
    expect(outcomes[2]).toEqual({
      status: "response-too-large",
      httpStatus: 200,
      message: "Read response was too large."
    });
    expect(outcomes[3]).toEqual({ status: "network-error", message: "Read failed." });
    expect(outcomes.every(Object.isFrozen)).toBe(true);
    const malformed = outcomes[0];
    if (malformed?.status !== "malformed-success") {
      throw new Error("Expected malformed-success evidence.");
    }
    expect(Object.isFrozen(malformed.problem)).toBe(true);
  });

  it("classifies only authentication Problems and preserves evidence", () => {
    const problem = (httpStatus: number) => ({
      kind: "problem" as const,
      httpStatus,
      problemSource: "problem-json" as const,
      problem: {
        status: httpStatus,
        title: "Denied",
        requestId: "request:one"
      },
      contractIssues: ["cache-control"] as ProblemResponseContractIssue[]
    });

    expect(mapSignedReadFailure(problem(401), MESSAGES)).toEqual({
      status: "authentication-failure",
      httpStatus: 401,
      problem: problem(401).problem,
      problemSource: "problem-json",
      contractIssues: ["cache-control"]
    });
    expect(mapSignedReadFailure(problem(403), MESSAGES)).toEqual({
      status: "problem",
      httpStatus: 403,
      problem: problem(403).problem,
      problemSource: "problem-json",
      contractIssues: ["cache-control"]
    });
    expect(mapSignedReadFailure(problem(503), MESSAGES)).toEqual({
      status: "problem",
      httpStatus: 503,
      problem: problem(503).problem,
      problemSource: "problem-json",
      contractIssues: ["cache-control"]
    });

    const source = problem(401);
    const mapped = mapSignedReadFailure(source, MESSAGES);
    source.problem.title = "Mutated after mapping";
    source.contractIssues.push("request-id");
    if (mapped.status !== "authentication-failure") {
      throw new Error("Expected authentication failure evidence.");
    }
    expect(mapped).toMatchObject({
      problem: { title: "Denied" },
      contractIssues: ["cache-control"]
    });
    expect(Object.isFrozen(mapped.problem)).toBe(true);
    expect(Object.isFrozen(mapped.contractIssues)).toBe(true);
    expect(Object.isFrozen(mapped)).toBe(true);
  });
});
