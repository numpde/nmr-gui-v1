import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

it.each([false, true])("freezes all source bytes and cleans its snapshot when capture fails=%s", fail => {
  const fixture = mkdtempSync(join(tmpdir(), "review source "));
  try {
    const source = join(fixture, "app");
    mkdirSync(join(source, "scripts"), { recursive: true });
    copyFileSync("/app/scripts/review-captures.json", join(source, "scripts/review-captures.json"));
    copyFileSync("/app/scripts/capture-manifest.mjs", join(source, "scripts/capture-manifest.mjs"));
    mkdirSync(join(source, "src"));
    writeFileSync(join(source, "src", "transitive.txt"), "original");
    writeFileSync(join(source, ".env"), "fixture credential excluded");
    writeFileSync(join(source, "scripts", "capture-welcome.mjs"), `
      import { existsSync, readFileSync, writeFileSync } from "node:fs";
      import { resolve } from "node:path";
      const snapshot = resolve("app");
      writeFileSync(process.env.FIXTURE_SOURCE + "/src/transitive.txt", "changed during capture");
      if (readFileSync(snapshot + "/src/transitive.txt", "utf8") !== "original") throw Error("Mutable source");
      if (existsSync(snapshot + "/.env")) throw Error("Credential copied");
      console.log(JSON.stringify({ snapshot, hashes: JSON.parse(readFileSync(process.env.UI_REVIEW_SOURCE_MANIFEST, "utf8")) }));
      ${fail ? 'throw Error("Expected capture failure");' : ""}
    `);
    const result = spawnSync(process.execPath, ["/app/scripts/capture.mjs", "welcome", "fixture"], {
      cwd: fixture, env: { ...process.env, FIXTURE_SOURCE: source }, encoding: "utf8", timeout: 10_000,
    });
    expect(result.status, result.stderr).toBe(fail ? 1 : 0);
    const receipt = JSON.parse(result.stdout);
    expect(receipt.hashes["src/transitive.txt"]).toBe(createHash("sha256").update("original").digest("hex"));
    expect(receipt.hashes["scripts/capture-welcome.mjs"]).toBeDefined();
    expect(Object.keys(receipt.hashes)).not.toContain(".env");
    expect(readFileSync(join(source, "src", "transitive.txt"), "utf8")).toBe("changed during capture");
    expect(existsSync(receipt.snapshot)).toBe(false);
  } finally {
    rmSync(fixture, { recursive: true });
  }
});

it("rejects source redirects while preserving their target", () => {
  const fixture = mkdtempSync(join(tmpdir(), "review redirect "));
  try {
    mkdirSync(join(fixture, "app"));
    const outside = join(fixture, "outside");
    writeFileSync(outside, "preserve");
    symlinkSync(outside, join(fixture, "app", "source.txt"));
    const result = spawnSync(process.execPath, ["/app/scripts/capture.mjs", "welcome", "fixture"], {
      cwd: fixture, encoding: "utf8", timeout: 10_000,
    });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("Capture source redirects are unsupported");
    expect(readFileSync(outside, "utf8")).toBe("preserve");
  } finally {
    rmSync(fixture, { recursive: true });
  }
});

it("rejects a source edit at the copy boundary before capture and releases the snapshot", () => {
  const fixture = mkdtempSync(join(tmpdir(), "review copy race "));
  try {
    const source = join(fixture, "app");
    mkdirSync(join(source, "scripts"), { recursive: true });
    copyFileSync("/app/scripts/review-captures.json", join(source, "scripts/review-captures.json"));
    copyFileSync("/app/scripts/capture-manifest.mjs", join(source, "scripts/capture-manifest.mjs"));
    writeFileSync(join(source, "scripts", "capture-welcome.mjs"), 'throw Error("Capture must not start");');
    const input = join(source, "transitive.txt");
    writeFileSync(input, "original");
    const probe = join(fixture, "copy-probe.json");
    const result = spawnSync(process.execPath, [
      "--import", "/app/tests/integration/faulting-copy.mjs", "/app/scripts/capture.mjs", "welcome", "fixture",
    ], { cwd: fixture, encoding: "utf8", timeout: 10_000, env: {
      ...process.env, NMR_GUI_COPY_MUTATION_FILE: input, NMR_GUI_COPY_PROBE_RESULT: probe,
    } });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("Capture source changed while copying");
    expect(result.stderr).not.toContain("Capture must not start");
    expect(readFileSync(input, "utf8")).toBe("changed at copy boundary");
    expect(existsSync(JSON.parse(readFileSync(probe, "utf8")).snapshot)).toBe(false);
  } finally {
    rmSync(fixture, { recursive: true });
  }
});

it("dispatches a new capture definition and publishes its manifest without changing existing owners", () => {
  const fixture = mkdtempSync(join(tmpdir(), "review definition "));
  try {
    const source = join(fixture, "app");
    const scripts = join(source, "scripts");
    mkdirSync(scripts, { recursive: true });
    copyFileSync("/app/scripts/capture-manifest.mjs", join(scripts, "capture-manifest.mjs"));
    writeFileSync(join(scripts, "review-captures.json"), JSON.stringify({
      future: { script: "producer.mjs", defaultName: "default-from-contract", manifest: "evidence/{name}-result.json" },
    }));
    writeFileSync(join(scripts, "producer.mjs"), `
      import { writeCaptureManifest } from './capture-manifest.mjs';
      await writeCaptureManifest({ name: process.argv[2] }, process.env.FIXTURE_OUTPUT);
    `);
    const output = join(fixture, "output");
    const result = spawnSync(process.execPath, ["/app/scripts/capture.mjs", "future", ""], {
      cwd: fixture, encoding: "utf8", timeout: 10_000, env: { ...process.env, FIXTURE_OUTPUT: output },
    });
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(readFileSync(join(output, "evidence/default-from-contract-result.json"), "utf8")))
      .toEqual({ name: "default-from-contract" });
  } finally {
    rmSync(fixture, { recursive: true });
  }
});

// The host extractor and the container writer admit the same relative POSIX grammar.
it.each(["../escape.json", "/outside.json", "x//result.json", "x/./result.json", "{unknown}.json", "x:result.json"])(
  "rejects manifest grammar %s before starting a producer", manifest => {
    const fixture = mkdtempSync(join(tmpdir(), "review manifest "));
    try {
      const scripts = join(fixture, "app/scripts");
      mkdirSync(scripts, { recursive: true });
      copyFileSync("/app/scripts/capture-manifest.mjs", join(scripts, "capture-manifest.mjs"));
      writeFileSync(join(scripts, "review-captures.json"), JSON.stringify({
        future: { script: "producer.mjs", defaultName: "fixture", manifest },
      }));
      writeFileSync(join(scripts, "producer.mjs"), 'throw Error("Producer must not start");');
      const result = spawnSync(process.execPath, ["/app/scripts/capture.mjs", "future", ""], {
        cwd: fixture, encoding: "utf8", timeout: 10_000,
      });
      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain("Capture manifest must remain inside its output directory");
      expect(result.stderr).not.toContain("Producer must not start");
    } finally {
      rmSync(fixture, { recursive: true });
    }
  },
);
