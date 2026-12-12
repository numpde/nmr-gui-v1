import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, expect, it } from "vitest";

import { apiContractFiles } from "../../scripts/api-contract-inputs.mjs";

const workspaces: string[] = [];
afterEach(() => {
  for (const workspace of workspaces.splice(0)) rmSync(workspace, { recursive: true });
});

function contractDirectory() {
  const workspace = mkdtempSync(join(tmpdir(), "GUI contracts "));
  workspaces.push(workspace);
  const root = join(workspace, "plain files");
  for (const file of Object.values(apiContractFiles)) {
    const target = join(root, file);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(join(process.env.API_CONTRACT_ROOT!, file), target);
  }
  const output = join(workspace, "generated");
  mkdirSync(output);
  return { root, output };
}

function generate(root: string | undefined, output: string, check = false) {
  const environment = { ...process.env };
  if (root === undefined) delete environment.API_CONTRACT_ROOT;
  else environment.API_CONTRACT_ROOT = root;
  return spawnSync(process.execPath, [
    "/app/scripts/generate-api-contract.mjs", "--output", output,
    ...(check ? ["--check"] : [])
  ], { env: environment, encoding: "utf8", timeout: 10_000 });
}

function artifacts(directory: string) {
  return Object.fromEntries(readdirSync(directory).sort().map(name =>
    [name, readFileSync(join(directory, name), "utf8")]
  ));
}

it("generates identical artifacts from relocated plain contract files, including paths with spaces", () => {
  const { root, output } = contractDirectory();
  const result = generate(root, output);
  expect(result.status, result.stderr).toBe(0);
  expect(artifacts(output)).toEqual(artifacts("/app/src/generated/nmr-api"));
  expect(generate(root, output, true).status).toBe(0);
}, 20_000);

it("detects changed inputs without writing and regenerates the complete owned output set", () => {
  const { root, output } = contractDirectory();
  expect(generate(root, output).status).toBe(0);
  const before = artifacts(output);
  const publicPath = join(root, apiContractFiles.public);
  const document = JSON.parse(readFileSync(publicPath, "utf8"));
  document.components.schemas.UploadDescription.maxLength += 1;
  writeFileSync(publicPath, JSON.stringify(document));
  const stale = generate(root, output, true);
  expect(stale.status).not.toBe(0);
  expect(stale.stderr).toContain("Generated API contract artifacts are stale");
  expect(artifacts(output)).toEqual(before);
  writeFileSync(join(output, "obsolete.ts"), "obsolete");
  const updated = generate(root, output);
  expect(updated.status, updated.stderr).toBe(0);
  expect(artifacts(output)).not.toHaveProperty("obsolete.ts");
  expect(artifacts(output)).not.toEqual(before);
  expect(generate(root, output, true).status).toBe(0);
}, 20_000);

it("requires an explicit root instead of falling back to repository inputs", () => {
  const { output } = contractDirectory();
  const result = generate(undefined, output);
  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain("API_CONTRACT_ROOT is required");
  expect(readdirSync(output)).toEqual([]);
});

it.each(Object.entries(apiContractFiles))(
  "rejects a missing %s input before changing generated files",
  (_name, file) => {
    const { root, output } = contractDirectory();
    writeFileSync(join(output, "retained.ts"), "prior client");
    rmSync(join(root, file));
    const result = generate(root, output);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(join(root, file));
    expect(artifacts(output)).toEqual({ "retained.ts": "prior client" });
  }
);

it.each(["userSigningV1", "userSigningV2"] as const)(
  "validates the selected %s schema before changing generated files",
  name => {
    const { root, output } = contractDirectory();
    writeFileSync(join(output, "retained.ts"), "prior client");
    writeFileSync(join(root, apiContractFiles[name]), "{}");
    const result = generate(root, output);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("incompatible with this client");
    expect(artifacts(output)).toEqual({ "retained.ts": "prior client" });
  }
);

it.each([null, true, [], "schema", 42].map(value => [value]))(
  "rejects malformed unreferenced component schemas before changing generated files: %j",
  value => {
    const { root, output } = contractDirectory();
    writeFileSync(join(output, "retained.ts"), "prior client");
    const path = join(root, apiContractFiles.public);
    const document = JSON.parse(readFileSync(path, "utf8"));
    document.components.schemas.FutureSchema = value;
    writeFileSync(path, JSON.stringify(document));
    const result = generate(root, output);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("OpenAPI snapshot component FutureSchema must be a schema object.");
    expect(artifacts(output)).toEqual({ "retained.ts": "prior client" });
  }
);

const providerConditionCatalogFixture = () => ({ version: 1, conditions: Object.fromEntries(
  ["retrying", "reconciling", "held"].map((name) => [name, {
    code: `test_${name}`, message: `Explanation ${name}`, next_action: `Action ${name}`
  }])
) });

it("projects changed provider explanations from the selected contract", () => {
  const { root, output } = contractDirectory();
  const path = join(root, apiContractFiles.public);
  const document = JSON.parse(readFileSync(path, "utf8"));
  document.components.schemas.ExecutionAttemptConditionCode["x-nmr-provider-conditions"] = providerConditionCatalogFixture();
  writeFileSync(path, JSON.stringify(document));
  const result = generate(root, output);
  expect(result.status, result.stderr).toBe(0);
  const projected = spawnSync(process.execPath, ["--input-type=module", "--eval",
    'const { schema } = await import(process.argv[1]); process.stdout.write(JSON.stringify(schema.providerConditions));',
    pathToFileURL(join(output, "schema-ExecutionAttemptConditionCode.ts")).href
  ], { encoding: "utf8", timeout: 10_000 });
  expect(projected.status, projected.stderr).toBe(0);
  expect(JSON.parse(projected.stdout)).toEqual(providerConditionCatalogFixture());
});

it.each([
  undefined,
    { ...providerConditionCatalogFixture(), version: 2 },
    { version: 1, conditions: { ...providerConditionCatalogFixture().conditions, held: { code: "INVALID CODE", message: "Explanation", next_action: "Action" } } },
    { version: 1, conditions: { ...providerConditionCatalogFixture().conditions, held: { code: "test_held", message: "Explanation", next_action: 12 } } },
    { ...providerConditionCatalogFixture(), inferred_policy: true },
    { version: 1, conditions: {} },
    { version: 1, conditions: { ...providerConditionCatalogFixture().conditions, extra: {} } },
    { version: 1, conditions: { ...providerConditionCatalogFixture().conditions, held: { code: "test_held", message: " ", next_action: "Action" } } },
    { version: 1, conditions: { ...providerConditionCatalogFixture().conditions, held: { code: "test_retrying", message: "Explanation", next_action: "Action" } } },
    { version: 1, conditions: { ...providerConditionCatalogFixture().conditions, held: { code: "test_held", message: "Explanation", next_action: "Action", retry: true } } }
])("rejects invalid provider catalogs before changing generated files: %j", value => {
  const { root, output } = contractDirectory();
  writeFileSync(join(output, "retained.ts"), "prior client");
  const path = join(root, apiContractFiles.public);
  const document = JSON.parse(readFileSync(path, "utf8"));
  document.components.schemas.ExecutionAttemptConditionCode["x-nmr-provider-conditions"] = value;
  writeFileSync(path, JSON.stringify(document));
  const result = generate(root, output);
  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain("API provider condition catalog");
  expect(artifacts(output)).toEqual({ "retained.ts": "prior client" });
});

it("reports a missing generated artifact without recreating it", () => {
  const { root, output } = contractDirectory();
  expect(generate(root, output).status).toBe(0);
  const path = join(output, "root-contract.ts");
  rmSync(path);
  const before = artifacts(output);
  const result = generate(root, output, true);
  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain("Generated API contract artifacts are stale");
  expect(result.stderr).toContain(path);
  expect(artifacts(output)).toEqual(before);
});

it("preserves filesystem read failures instead of reporting stale output", () => {
  const { root, output } = contractDirectory();
  expect(generate(root, output).status).toBe(0);
  const before = artifacts(output);
  const path = join(output, "root-contract.ts");
  chmodSync(path, 0);
  try {
    const result = generate(root, output, true);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("EACCES");
    expect(result.stderr).toContain(path);
    expect(result.stderr).not.toContain("Generated API contract artifacts are stale");
  } finally {
    chmodSync(path, 0o644);
  }
  expect(artifacts(output)).toEqual(before);
});
