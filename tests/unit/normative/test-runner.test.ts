import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const runner = resolve("scripts/run-tests.mjs");
const workspaces: string[] = [];
afterEach(() => { for (const path of workspaces.splice(0)) rmSync(path, { recursive: true, force: true }); });

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "gui-test-runner-"));
  workspaces.push(directory);
  for (const [program, name] of [["typescript/bin/tsc", "tsc"], ["vitest/vitest.mjs", "vitest"]] as const) {
    const file = join(directory, "node_modules", program);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `import('node:fs').then(fs => {
      fs.appendFileSync(process.env.RUNNER_RECORD, JSON.stringify({ program: ${JSON.stringify(name)}, args: process.argv.slice(2) }) + '\\n');
      if (${JSON.stringify(name)} === 'tsc') process.exit(Number(process.env.TSC_STATUS || 0));
      process.exit(Number(process.env.VITEST_STATUS || 0));
    });`);
  }
  const files = ["tests/unit/example.test.ts", "tests/unit/other.test.tsx", "tests/repo-checks/example.test.ts"];
  for (const file of files) {
    mkdirSync(dirname(join(directory, file)), { recursive: true });
    writeFileSync(join(directory, file), "");
  }
  const record = join(directory, "record.jsonl");
  return {
    directory,
    run(suite: string, selection = "", env: Record<string, string> = {}) {
      const result = spawnSync(process.execPath, [runner, suite], {
        cwd: directory, encoding: "utf8",
        env: { ...process.env, NMR_GUI_TEST_FILES: selection, RUNNER_RECORD: record, ...env }
      });
      const calls: { program: string; args: string[] }[] = existsSync(record)
        ? readFileSync(record, "utf8").trim().split("\n").map(line => JSON.parse(line)) : [];
      return { ...result, calls };
    }
  };
}

describe("shared test runner", () => {
  it.each(["unit", "repo-checks"])("keeps the default full %s suite behind its complete type-check", suite => {
    const result = fixture().run(suite);
    expect(result.status, result.stderr).toBe(0);
    expect(result.calls).toEqual([
      { program: "tsc", args: ["--noEmit", "--project", `tsconfig.${suite}.json`] },
      { program: "vitest", args: ["run", "--config", "vite.config.ts", `tests/${suite}`] }
    ]);
  });

  it("passes selected files as individual arguments after the full type-check", () => {
    const result = fixture().run("unit", "tests/unit/example.test.ts   tests/unit/other.test.tsx");
    expect(result.status, result.stderr).toBe(0);
    expect(result.calls).toEqual([
      { program: "tsc", args: ["--noEmit", "--project", "tsconfig.unit.json"] },
      { program: "vitest", args: ["run", "--config", "vite.config.ts", "tests/unit/example.test.ts", "tests/unit/other.test.tsx"] }
    ]);
  });

  it.each(["--passWithNoTests", "tests/repo-checks/example.test.ts", "tests/unit/../unit/example.test.ts", "tests/unit/missing.test.ts", "tests/unit/*.test.ts", "tests/unit/example.test.ts;touch", "$(touch marker)", "`touch marker`"])("rejects invalid selectors before starting either tool: %s", selection => {
    const context = fixture();
    const result = context.run("unit", selection);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("TEST_FILES must name existing test files under tests/unit");
    expect(result.calls).toEqual([]);
    expect(existsSync(join(context.directory, "marker"))).toBe(false);
  });

  it("rejects symlinked test files", () => {
    const context = fixture();
    symlinkSync("example.test.ts", join(context.directory, "tests/unit/linked.test.ts"));
    expect(context.run("unit", "tests/unit/linked.test.ts").status).toBe(2);
  });

  it("stops on a failed type-check and propagates test failures", () => {
    const failedTypes = fixture().run("unit", "", { TSC_STATUS: "17" });
    expect(failedTypes.status).toBe(17);
    expect(failedTypes.calls.map(call => call.program)).toEqual(["tsc"]);
    const failedTests = fixture().run("unit", "", { VITEST_STATUS: "23" });
    expect(failedTests.status).toBe(23);
    expect(failedTests.calls.map(call => call.program)).toEqual(["tsc", "vitest"]);
  });
});
