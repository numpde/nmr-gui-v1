export const ADVISORY_EXIT_CODE = 10;

function isRecord(value) {
  return value !== null && typeof value === "object";
}

function walk(tasks, output) {
  for (const task of tasks) {
    if (!isRecord(task)) continue;
    if (task.type === "test") output.tests += 1;
    if (task.type === "test" && (task.state === "failed" || task.state === "fail")) {
      output.failures.push(task);
    }
    if (Array.isArray(task.tasks)) walk(task.tasks, output);
  }
}

function isSunsetError(error) {
  return isRecord(error) &&
    error.name === "ArchitectureSunsetViolation" &&
    error.code === "NMR_GUI_ARCHITECTURE_SUNSET_VIOLATION" &&
    Array.isArray(error.violations) &&
    error.violations.every((violation) => typeof violation === "string");
}

export function classifyArchitectureReport(report) {
  if (!isRecord(report) || report.complete !== true || !Array.isArray(report.files) ||
      !Array.isArray(report.errors)) {
    return { kind: "blocking", reason: "invalid or incomplete structured report" };
  }
  const state = { tests: 0, failures: [] };
  walk(report.files, state);
  if (state.tests === 0) {
    return { kind: "blocking", reason: "zero discovered architecture tests" };
  }
  if (report.errors.length > 0) {
    return { kind: "blocking", reason: "runner or unhandled error", failures: state.failures };
  }
  if (state.failures.length === 0) {
    return { kind: "green", failures: [] };
  }
  const violations = [];
  for (const failure of state.failures) {
    if (!Array.isArray(failure.errors) || failure.errors.length !== 1 ||
        !isSunsetError(failure.errors[0])) {
      return { kind: "blocking", reason: "non-sunset test failure", failures: state.failures };
    }
    violations.push(...failure.errors[0].violations);
  }
  return {
    kind: "yellow",
    exitCode: ADVISORY_EXIT_CODE,
    failures: state.failures,
    violations: [...new Set(violations)].sort()
  };
}
