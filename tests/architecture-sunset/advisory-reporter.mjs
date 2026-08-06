import { writeFileSync } from "node:fs";

function errorRecord(error) {
  if (error === null || typeof error !== "object") return error;
  const record = {};
  for (const key of ["name", "message", "code", "violations", "stack"]) {
    if (key in error) record[key] = error[key];
  }
  return record;
}

function taskRecord(task, ancestors = []) {
  const name = typeof task.name === "string" ? task.name : "";
  const nextAncestors = task.type === "suite"
    ? [...ancestors, name]
    : ancestors;
  const result = task.result;
  return {
    type: task.type,
    name,
    ancestors,
    state: result?.state ?? null,
    errors: (result?.errors ?? task.errors ?? []).map(errorRecord),
    tasks: (task.tasks ?? []).map((child) => taskRecord(child, nextAncestors))
  };
}

export default class ArchitectureAdvisoryReporter {
  onFinished(files, errors = []) {
    const output = process.env.NMR_GUI_ARCHITECTURE_SUNSET_REPORT;
    if (output === undefined) {
      throw new Error("NMR_GUI_ARCHITECTURE_SUNSET_REPORT is required");
    }
    writeFileSync(output, JSON.stringify({
      complete: true,
      files: files.map((file) => taskRecord(file)),
      errors: errors.map(errorRecord)
    }));
  }
}
