import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const PUBLIC_SOURCE = "openapi.v1.json";
const PUBLIC_SNAPSHOT = "nmr_api_public.v1.json";
const SIGNING_SCHEMA = "project_owner_private_signing.v1.schema.json";

function readJson(directory, filename, label) {
  const sourcePath = path.join(directory, filename);
  const raw = readFileSync(sourcePath, "utf8");
  let value;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error(`${label} must be valid JSON.`);
  }
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${label} must be a JSON object.`);
  }
  return { raw, value };
}

function updateApiContract(inputDirectory, outputDirectory) {
  const publicContract = readJson(
    inputDirectory,
    PUBLIC_SOURCE,
    "Public OpenAPI contract"
  );
  if (publicContract.value.openapi !== "3.1.1") {
    throw new Error("Public OpenAPI contract must publish OpenAPI 3.1.1.");
  }

  const signingContract = readJson(
    inputDirectory,
    SIGNING_SCHEMA,
    "Project-owner signing schema"
  );
  if (
    signingContract.value.$id !==
      "nmr.authority_bootstrap.client_signing.v1" ||
    signingContract.value.$schema !==
      "https://json-schema.org/draft/2020-12/schema"
  ) {
    throw new Error(
      "Project-owner signing schema must publish the expected v1 identity and dialect."
    );
  }

  writeFileSync(path.join(outputDirectory, PUBLIC_SNAPSHOT), publicContract.raw);
  writeFileSync(path.join(outputDirectory, SIGNING_SCHEMA), signingContract.raw);
}

function main(argv) {
  if (argv.length !== 2) {
    throw new Error(
      "Usage: node update-api-contract.mjs INPUT_DIRECTORY OUTPUT_DIRECTORY"
    );
  }
  updateApiContract(argv[0], argv[1]);
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
