import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const updater = "/repo/docker/operations/update-api-contract.mjs";
const signingSchemaName = "project_owner_private_signing.v1.schema.json";
const temporaryRoots: string[] = [];

function directories(): { input: string; output: string } {
  const root = mkdtempSync(path.join(os.tmpdir(), "nmr-gui-api-contract-"));
  temporaryRoots.push(root);
  const input = path.join(root, "input");
  const output = path.join(root, "output");
  mkdirSync(input);
  mkdirSync(output);
  return { input, output };
}

function writeValidInput(input: string): {
  publicContract: string;
  signingSchema: string;
} {
  const publicContract = '{\n  "openapi": "3.1.1",\n  "info": {}\n}\n';
  const signingSchema = [
    "{",
    '  "$id": "nmr.authority_bootstrap.client_signing.v1",',
    '  "$schema": "https://json-schema.org/draft/2020-12/schema"',
    "}",
    ""
  ].join("\n");
  writeFileSync(path.join(input, "openapi.v1.json"), publicContract);
  writeFileSync(path.join(input, signingSchemaName), signingSchema);
  return { publicContract, signingSchema };
}

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

describe("API contract updater", () => {
  it("copies both admitted artifacts byte-for-byte", () => {
    const { input, output } = directories();
    const expected = writeValidInput(input);

    execFileSync(process.execPath, [updater, input, output]);

    expect(readFileSync(
      path.join(output, "nmr_api_public.v1.json"),
      "utf8"
    )).toBe(expected.publicContract);
    expect(readFileSync(path.join(output, signingSchemaName), "utf8"))
      .toBe(expected.signingSchema);
  });

  it.each([
    {
      artifact: "public contract",
      replace(input: string) {
        writeFileSync(path.join(input, "openapi.v1.json"), '{"openapi":"3.0.0"}');
      },
      message: "Public OpenAPI contract must publish OpenAPI 3.1.1."
    },
    {
      artifact: "signing schema",
      replace(input: string) {
        writeFileSync(path.join(input, signingSchemaName), '{"$id":"wrong"}');
      },
      message: "Project-owner signing schema must publish the expected v1 identity and dialect."
    }
  ])("rejects an invalid $artifact before writing output", ({ replace, message }) => {
    const { input, output } = directories();
    writeValidInput(input);
    replace(input);

    const result = spawnSync(process.execPath, [updater, input, output], {
      encoding: "utf8"
    });

    expect(result.status).toBe(1);
    expect(result.stderr.trim()).toBe(message);
    expect(readdirSync(output)).toEqual([]);
  });
});
