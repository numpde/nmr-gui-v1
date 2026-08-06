import { describe, expect, it } from "vitest";

import {
  ADVISORY_EXIT_CODE,
  classifyArchitectureReport
} from "../../../tests/architecture-sunset/advisory-result-classifier.mjs";
import {
  ArchitectureSunsetViolation,
  expectNoViolations
} from "../../../tests/architecture-sunset/workspace-architecture-support";

const sunsetError = (violations: string[]) => ({
  name: "ArchitectureSunsetViolation",
  code: "NMR_GUI_ARCHITECTURE_SUNSET_VIOLATION",
  violations
});
const report = (failures: unknown[] = [], errors: unknown[] = []) => ({
  complete: true,
  errors,
  files: [{
    type: "suite",
    name: "workspace",
    tasks: [{
      type: "suite",
      name: "sunset",
      tasks: failures
    }]
  }]
});
const failed = (name: string, errors: unknown[]) => ({
  type: "test",
  name,
  ancestors: ["workspace", "sunset"],
  state: "failed",
  errors
});
const passed = { type: "test", name: "passes", state: "pass", errors: [] };

describe("architecture sunset advisory classifier", () => {
  it("brands a sorted, immutable destination violation inventory", () => {
    let thrown: unknown;
    try {
      expectNoViolations(["z", "a"]);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(ArchitectureSunsetViolation);
    expect(thrown).toMatchObject({
      name: "ArchitectureSunsetViolation",
      code: "NMR_GUI_ARCHITECTURE_SUNSET_VIOLATION",
      violations: ["a", "z"]
    });
    expect(Object.isFrozen((thrown as ArchitectureSunsetViolation).violations)).toBe(true);
    expect(() => expectNoViolations([])).not.toThrow();
    expect(new Error("ordinary")).not.toBeInstanceOf(ArchitectureSunsetViolation);
  });

  it("returns green for a complete passing report", () => {
    expect(classifyArchitectureReport(report([passed]))).toMatchObject({ kind: "green" });
  });

  it("returns the dedicated advisory code only for branded violations", () => {
    const result = classifyArchitectureReport(report([
      failed("one", [sunsetError(["z", "a"])]),
      failed("two", [sunsetError(["b"])])
    ]));
    expect(result).toMatchObject({
      kind: "yellow",
      exitCode: ADVISORY_EXIT_CODE,
      violations: ["a", "b", "z"]
    });
  });

  it.each([
    ["ordinary assertion", [{ name: "AssertionError", message: "wrong" }]],
    ["timeout", [{ name: "Error", message: "Test timed out" }]],
    ["mixed result", [sunsetError(["a"]), { name: "Error", message: "wrong" }]]
  ])("blocks %s", (_label, errors) => {
    expect(classifyArchitectureReport(report([failed("bad", errors)]))).toMatchObject({ kind: "blocking" });
  });

  it.each([
    ["hook error", [{ name: "Error", message: "beforeEach" }]],
    ["unhandled rejection", [{ name: "Error", message: "rejection" }]]
  ])("blocks %s", (_label, errors) => {
    expect(classifyArchitectureReport(report([passed], errors))).toMatchObject({ kind: "blocking" });
  });

  it("blocks malformed, incomplete, and empty reports", () => {
    expect(classifyArchitectureReport({})).toMatchObject({ kind: "blocking" });
    expect(classifyArchitectureReport({ complete: true, files: [], errors: [] })).toMatchObject({ kind: "blocking" });
  });
});
