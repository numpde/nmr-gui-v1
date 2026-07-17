import { describe, expect, expectTypeOf, it } from "vitest";

import {
  isProjectRef,
  requireProjectRef,
  type ProjectRef
} from "../../../src/api/project-ref";
import {
  isOperationRef,
  requireOperationRef,
  type OperationRef
} from "../../../src/api/operation-ref";
import {
  isPrincipalRef,
  requirePrincipalRef,
  type PrincipalRef
} from "../../../src/api/principal-ref";
import {
  isJobCancellationOperationRef,
  requireJobCancellationOperationRef,
  type JobCancellationOperationRef
} from "../../../src/api/job-cancellation-operation-ref";

describe("ProjectRef", () => {
  it("admits the published Project identity grammar", () => {
    for (const value of ["project:alpha", "project:alpha_1.-"]) {
      expect(requireProjectRef("test Project", value)).toBe(value);
    }
    for (const value of [
      undefined,
      "",
      "project",
      "project:",
      "project2:alpha",
      "Project:alpha",
      "project:alpha beta",
      "project:alpha\n"
    ])
      expect(isProjectRef(value)).toBe(false);
  });

  it("remains nominally distinct from unchecked text", () => {
    expectTypeOf<ProjectRef>().not.toEqualTypeOf<string>();
  });
});

describe("OperationRef", () => {
  it("admits the published bounded mutation identity grammar", () => {
    for (const value of ["operation:one", "job_create.1:retry-2"]) {
      expect(requireOperationRef("test operation", value)).toBe(value);
    }
    for (const value of ["", " operation:one", "operation/one", "x".repeat(129)]) {
      expect(isOperationRef(value)).toBe(false);
    }
    expectTypeOf<OperationRef>().not.toEqualTypeOf<string>();
  });
});

describe("PrincipalRef", () => {
  it("admits direct and provider principal identities only", () => {
    for (const value of [
      "principal:owner",
      "principal:tenant:owner",
      "provider:nmr-core"
    ]) {
      expect(requirePrincipalRef("test principal", value)).toBe(value);
    }
    for (const value of ["actor:owner", "principal:", "provider:", " principal:owner"]) {
      expect(isPrincipalRef(value)).toBe(false);
    }
    expectTypeOf<PrincipalRef>().not.toEqualTypeOf<string>();
  });
});

describe("JobCancellationOperationRef", () => {
  it("admits only the server-owned cancellation operation namespace", () => {
    const value = `job_cancellation:sha256:${"a".repeat(64)}`;
    expect(requireJobCancellationOperationRef("test cancellation", value))
      .toBe(value);
    for (const invalid of ["operation:one", `${value}0`, value.toUpperCase()]) {
      expect(isJobCancellationOperationRef(invalid)).toBe(false);
    }
    expectTypeOf<JobCancellationOperationRef>().not.toEqualTypeOf<string>();
  });
});
