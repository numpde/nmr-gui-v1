import { spawnSync } from "node:child_process";
import { existsSync, realpathSync, statSync } from "node:fs";
import { resolve } from "node:path";

const suite = process.argv[2];
if (process.argv.length !== 3 || !["unit", "repo-checks"].includes(suite)) {
  console.error("Select the unit or repo-checks test suite.");
  process.exit(2);
}

const directory = `tests/${suite}`;
const selection = (process.env.NMR_GUI_TEST_FILES ?? "").trim();
const files = selection === "" ? [] : selection.split(/\s+/);
for (const file of files) {
  if (!file.startsWith(`${directory}/`) || !/^[a-zA-Z0-9_./-]+\.(test|spec)\.tsx?$/.test(file) ||
      file.split("/").some(part => part === "." || part === ".." || part === "") ||
      !existsSync(file) || !statSync(file).isFile() || realpathSync(file) !== resolve(file)) {
    console.error(`TEST_FILES must name existing test files under ${directory}; rejected ${JSON.stringify(file)}.`);
    process.exit(2);
  }
}

// Selection changes Vitest's file filters, never the suite's type-check or
// container policy. Execute argv directly so selectors cannot become shell code.
for (const [program, args] of [
  ["node_modules/typescript/bin/tsc", ["--noEmit", "--project", `tsconfig.${suite}.json`]],
  ["node_modules/vitest/vitest.mjs", ["run", "--config", "vite.config.ts", ...(files.length === 0 ? [directory] : files)]]
]) {
  const result = spawnSync(process.execPath, [program, ...args], { stdio: "inherit" });
  if (result.error) throw new Error(`Cannot start ${program}.`, { cause: result.error });
  if (result.signal) process.kill(process.pid, result.signal);
  if (result.status !== 0) process.exit(result.status ?? 1);
}
