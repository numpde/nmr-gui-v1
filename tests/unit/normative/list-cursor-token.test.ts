import { describe, expect, expectTypeOf, it } from "vitest";

import {
  isAnalysisKindListCursorToken,
  isAnalysisResultListCursorToken,
  isExecutionAttemptListCursorToken,
  isJobListCursorToken,
  isProjectListCursorToken,
  type AnalysisKindListCursorToken,
  type AnalysisResultListCursorToken,
  type ExecutionAttemptListCursorToken,
  type JobListCursorToken,
  type ProjectListCursorToken
} from "../../../src/api/list-cursor-token";

describe("list cursor tokens", () => {
  const validators = [
    isJobListCursorToken,
    isProjectListCursorToken,
    isAnalysisKindListCursorToken,
    isAnalysisResultListCursorToken,
    isExecutionAttemptListCursorToken
  ];

  it("admits the same canonical base64url wire syntax", () => {
    for (const accepts of validators) {
      expect(accepts("bmV4dA")).toBe(true);
      for (const value of [
        undefined,
        "",
        "abc=",
        "abc+def",
        "abc/def",
        "abc def"
      ]) {
        expect(accepts(value)).toBe(false);
      }
    }
  });

  it("keeps every route cursor nominally distinct", () => {
    expectTypeOf<JobListCursorToken>()
      .not.toEqualTypeOf<ProjectListCursorToken>();
    expectTypeOf<JobListCursorToken>()
      .not.toEqualTypeOf<AnalysisKindListCursorToken>();
    expectTypeOf<JobListCursorToken>()
      .not.toEqualTypeOf<AnalysisResultListCursorToken>();
    expectTypeOf<ProjectListCursorToken>()
      .not.toEqualTypeOf<AnalysisKindListCursorToken>();
    expectTypeOf<ProjectListCursorToken>()
      .not.toEqualTypeOf<AnalysisResultListCursorToken>();
    expectTypeOf<AnalysisKindListCursorToken>()
      .not.toEqualTypeOf<AnalysisResultListCursorToken>();
    expectTypeOf<ExecutionAttemptListCursorToken>()
      .not.toEqualTypeOf<AnalysisResultListCursorToken>();
    expectTypeOf<ExecutionAttemptListCursorToken>()
      .not.toEqualTypeOf<JobListCursorToken>();
  });
});
