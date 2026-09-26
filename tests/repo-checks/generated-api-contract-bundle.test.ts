import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { build, type Rollup } from "vite";
import { expect, it } from "vitest";

const GENERATED_DIRECTORY = "/app/src/generated/nmr-api";

it("gives every generated validator its own runtime module", () => {
  const generatedNames = readdirSync(GENERATED_DIRECTORY);
  const validatorFiles = generatedNames.filter((name) =>
    /^validator-.+\.js$/.test(name)
  );

  expect(validatorFiles.length).toBeGreaterThan(0);
  expect(generatedNames).not.toContain("validators.js");
  for (const name of validatorFiles) {
    const source = readFileSync(join(GENERATED_DIRECTORY, name), "utf8");
    const exports = [...source.matchAll(/export const (validate[A-Za-z0-9_]+)/g)]
      .map((match) => match[1]);
    expect(exports, name).toEqual([name.slice("validator-".length, -".js".length)]);
  }
});

it("isolates the real credential-import entry from public API validators", async () => {
  const code = await bundle(`
    import { USER_SIGNING_IMPORT_CONTRACT } from "/app/src/auth/user-signing-import-contract.ts";
    globalThis.__contractIsolationProbe = USER_SIGNING_IMPORT_CONTRACT;
  `);

  expect(code).toContain("nmr.user.private_signing_credential.v1");
  expect(code).not.toContain("nmr.upload.metadata.response.v1");
  expect(code).not.toContain("nmr.job.create.response.v1");
});

it.each([
  ["project list", "operation-projectList.ts", "project_list", "nmr.job.create.response.v1"],
  ["Job creation", "operation-jobCreate.ts", "job_create", "nmr.upload.read_capability.response.v1"]
])("isolates the %s operation from unrelated operation validators", async (
  _label,
  moduleName,
  ownSentinel,
  unrelatedSentinel
) => {
  const code = await bundle(`
    import { operation } from "${GENERATED_DIRECTORY}/${moduleName}";
    globalThis.__operationIsolationProbe = operation;
  `);

  expect(code).toContain(ownSentinel);
  expect(code).not.toContain(unrelatedSentinel);
});

async function bundle(source: string): Promise<string> {
  const directory = mkdtempSync(join(tmpdir(), "nmr-contract-isolation-"));
  const entry = join(directory, "entry.mjs");
  writeFileSync(entry, source);

  try {
    const result = await build({
      configFile: false,
      logLevel: "silent",
      build: {
        minify: false,
        write: false,
        rollupOptions: { input: entry }
      }
    });
    const buildResults = (Array.isArray(result) ? result : [result]) as Rollup.RollupOutput[];
    return buildResults.flatMap(({ output }) => output)
      .filter((output): output is Rollup.OutputChunk => output.type === "chunk")
      .map((output) => output.code)
      .join("\n");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
