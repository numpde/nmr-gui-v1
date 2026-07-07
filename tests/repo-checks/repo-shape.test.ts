import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = "/repo";

function repoPath(...parts: string[]): string {
  return path.join(repoRoot, ...parts);
}

function listDir(relativePath: string): string[] {
  return readdirSync(repoPath(relativePath)).sort();
}

function expectMissing(relativePath: string): void {
  expect(
    existsSync(repoPath(relativePath)),
    `${relativePath} must not exist`
  ).toBe(false);
}

describe("repository shape", () => {
  it("keeps JavaScript ownership under app", () => {
    expectMissing("package.json");
    expectMissing("package-lock.json");
    expectMissing("tsconfig.json");
    expectMissing("vite.config.ts");
    expectMissing("vitest.config.ts");
    expectMissing("playwright.config.ts");

    expect(statSync(repoPath("app", "package.json")).isFile()).toBe(true);
    expect(statSync(repoPath("app", "package-lock.json")).isFile()).toBe(true);
    expect(statSync(repoPath("app", "tsconfig.json")).isFile()).toBe(true);
    expect(statSync(repoPath("app", "vite.config.ts")).isFile()).toBe(true);
  });

  it("keeps Docker implementation under the decided roots", () => {
    expect(listDir("docker")).toEqual(["compose", "containers"]);
    expect(listDir("docker/compose")).toEqual([
      "npm-deps.build-from-package-lock.yml",
      "npm-deps.update-package-lock.yml",
      "tests.repo-checks.yml",
      "tests.unit.yml"
    ]);
    expect(listDir("docker/containers")).toEqual(["npm-deps"]);
  });

  it("does not commit generated dependency or build artifacts", () => {
    for (const relativePath of [
      "node_modules",
      "app/node_modules",
      "dist",
      "app/dist",
      "app/.vite",
      "app/coverage",
      "runtime-config.js",
      "app/public/runtime-config.js",
      "app/dist/runtime-config.js"
    ]) {
      expectMissing(relativePath);
    }
  });
});
