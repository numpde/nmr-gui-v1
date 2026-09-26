import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { build, type Rollup } from "vite";
import { expect, it } from "vitest";

it("tree-shakes unrelated generated validators from a production bundle", async () => {
  const directory = mkdtempSync(join(tmpdir(), "nmr-contract-tree-shake-"));
  const entry = join(directory, "entry.mjs");
  writeFileSync(entry, `
    import { validateProjectRef } from "/app/src/api/generated/validators.js";
    globalThis.__contractTreeShakeProbe = validateProjectRef;
  `);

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
    const outputs = buildResults.flatMap(
      (buildResult) => buildResult.output
    );
    const code = outputs
      .filter((output): output is Rollup.OutputChunk => output.type === "chunk")
      .map((output) => output.code)
      .join("\n");

    expect(code).toContain("project:");
    expect(code).not.toContain("nmr.upload.metadata.response.v1");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

it("keeps an operation bundle isolated from unrelated operations", async () => {
  const directory = mkdtempSync(join(tmpdir(), "nmr-operation-tree-shake-"));
  const entry = join(directory, "entry.mjs");
  writeFileSync(entry, `
    import { operation } from "/app/src/api/generated/operation-projectList.ts";
    globalThis.__operationTreeShakeProbe = operation;
  `);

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
    const code = buildResults.flatMap(({ output }) => output)
      .filter((output): output is Rollup.OutputChunk => output.type === "chunk")
      .map((output) => output.code)
      .join("\n");

    expect(code).toContain("project_list");
    expect(code).not.toContain("nmr.job.create.response.v1");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
