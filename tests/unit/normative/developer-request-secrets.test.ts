import { describe, expect, it } from "vitest";
import type { PreparedJobCreateAttempt } from "../../../src/features/workspace/job-create-workflow";
import {
  bodylessRequestRenderSecrets,
  jsonRequestRenderSecrets,
  jobCreateRenderSecrets,
  jobListRenderSecrets,
  paginationRenderSecrets
} from "../../../src/features/workspace/developer-request-secrets";

describe("developer request secrets", () => {
  it("bodylessRequestRenderSecrets preserves order and immutability", () => {
    const originalScope = ["foo", "bar"];
    const result = bodylessRequestRenderSecrets("cred-123", originalScope);
    expect(result).toEqual(["cred-123", "foo", "bar"]);
    expect(Object.isFrozen(result)).toBe(true);
    // Mutating the original scope should not affect the result
    const mutated = [...originalScope];
    mutated[0] = "baz";
    expect(result[1]).toBe("foo");
  });

  it("jsonRequestRenderSecrets appends body", () => {
    const result = jsonRequestRenderSecrets("cred", ["foo"], "{\"x\":1}");
    expect(result).toEqual(["cred", "foo", "{\"x\":1}"]);
    expect(Object.isFrozen(result)).toBe(true);
  });

  it("jobCreateRenderSecrets includes the credential, exact body, and identifiers", () => {
    const attempt = {
      actorRef: "principal:owner",
      projectRef: "project:alpha",
      body: "{\"job_ref\":\"job:one\"}",
      url: "https://api.example.test/v1/jobs",
      draft: {
        identity: { jobRef: "job:one", operationRef: "operation:one" },
        analysisKindRef: "analysis-kind:one",
        description: "description",
        specification: "specification"
      }
    } as unknown as PreparedJobCreateAttempt;
    expect(jobCreateRenderSecrets("credential:one", attempt)).toEqual([
      "credential:one",
      attempt.body,
      "job:one",
      "operation:one",
      "project:alpha",
      "analysis-kind:one"
    ]);
  });

  it("jobListRenderSecrets returns encoded component when high signal", () => {
    const secret = "project:alpha";
    const result = jobListRenderSecrets(secret);
    expect(result).toEqual([secret, encodeURIComponent(secret)]);
  });

  it("jobListRenderSecrets returns empty when not high signal", () => {
    const secret = "short";
    expect(jobListRenderSecrets(secret)).toEqual([]);
  });

  it("paginationRenderSecrets appends cursor", () => {
    const base = ["a", "b"];
    expect(paginationRenderSecrets(base, "c")).toEqual(["a", "b", "c"]);
    expect(paginationRenderSecrets(base, undefined)).toEqual(["a", "b"]);
  });
});
