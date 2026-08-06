import { readFileSync, unlinkSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { classifyArchitectureReport, ADVISORY_EXIT_CODE } from "./advisory-result-classifier.mjs";

const reportPath = `/tmp/nmr-gui-architecture-sunset-${process.pid}.json`;
const vitestPath = path.resolve("node_modules/vitest/vitest.mjs");
let child;
try {
  child = spawnSync(process.execPath, [
    vitestPath,
    "run",
    "--config",
    "vite.architecture-sunset.config.ts",
    "--reporter=default",
    "--reporter=./tests/architecture-sunset/advisory-reporter.mjs"
  ], {
    env: { ...process.env, NMR_GUI_ARCHITECTURE_SUNSET_REPORT: reportPath },
    stdio: "inherit"
  });
  if (child.error !== undefined || child.signal !== null) {
    console.error("architecture sunset lane: blocking runner failure");
    process.exitCode = child.status ?? 2;
  } else {
    let report;
    try {
      report = JSON.parse(readFileSync(reportPath, "utf8"));
    } catch {
      console.error("architecture sunset lane: blocking missing or invalid report");
      process.exitCode = child.status === 0 ? 2 : child.status ?? 2;
    }
    if (report !== undefined) {
      const result = classifyArchitectureReport(report);
      for (const failure of result.failures ?? []) {
        console.error(`failed architecture test: ${[...(failure.ancestors ?? []), failure.name].join(" > ")}`);
        for (const error of failure.errors ?? []) console.error(error.stack ?? error.message ?? String(error));
      }
      if (result.violations !== undefined) {
        for (const violation of result.violations) console.error(`sunset violation: ${violation}`);
      }
      console.error(`architecture sunset tests: ${result.kind}`);
      if (result.kind === "green") process.exitCode = 0;
      else if (result.kind === "yellow") process.exitCode = ADVISORY_EXIT_CODE;
      else {
        console.error(`architecture sunset lane: blocking (${result.reason})`);
        process.exitCode = child.status === 0 ? 2 : child.status ?? 2;
      }
    }
  }
} finally {
  try { unlinkSync(reportPath); } catch { /* report cleanup is best effort */ }
}
