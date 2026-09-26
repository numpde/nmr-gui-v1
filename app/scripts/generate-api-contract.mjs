import { readFile, readdir, rename, unlink, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

import Ajv2020 from "ajv/dist/2020.js";
import { _ } from "ajv/dist/compile/codegen/index.js";
import addFormats from "ajv-formats";
import standaloneCode from "ajv/dist/standalone/index.js";
import openapiTS, { astToString } from "openapi-typescript";

import {
  buildApiContractModel,
  projectOpenApiForTypeGeneration
} from "./api-contract-model.mjs";
import {
  renderOperation,
  renderRootContract,
  renderSchemaFacts,
  renderValidatorDeclarations
} from "./render-api-contract.mjs";

const options = parseOptions(process.argv.slice(2));
const snapshotPath = resolve(options.snapshot ?? "../api-contract/nmr_api_public.v1.json");
const outputDirectory = resolve(options.output ?? "src/api/generated");
const checkOnly = options.check;

const snapshotText = await readFile(snapshotPath, "utf8");
const snapshot = JSON.parse(snapshotText);
const model = buildApiContractModel(snapshot);
const generatedTypes = `${astToString(
  await openapiTS(projectOpenApiForTypeGeneration(snapshot), { alphabetize: true })
).trimEnd()}\n`;
const ajv = new Ajv2020({
  code: { esm: true, source: true },
  strict: true,
  // OpenAPI uses conditional `required` branches against properties declared
  // by their enclosing object. JSON Schema permits that shape.
  strictRequired: false,
  // Composed schemas may apply object keywords beside an object-valued $ref.
  strictTypes: false
});
addFormats(ajv);
ajv.addKeyword({
  keyword: "x-nmr-max-utf8-bytes",
  type: "string",
  schemaType: "number",
  code(context) {
    const { data, schemaCode } = context;
    context.fail(_`new TextEncoder().encode(${data}).byteLength > ${schemaCode}`);
  }
});
for (const [schemaId, schema] of Object.entries(model.validatorSchemas)) {
  ajv.addSchema(schema, schemaId);
}
for (const { schemaId, schema } of Object.values(model.inlineValidatorSchemas)) {
  ajv.addSchema(schema, schemaId);
}
const outputs = new Map([
  ["public-api.d.ts", generatedTypes],
  ["root-contract.ts", renderRootContract(model.root)]
]);
for (const operation of model.operations) {
  outputs.set(`operation-${operation.operationId}.ts`, renderOperation(operation));
}
const schemaIds = Object.keys(model.validatorSchemas).sort();
const validatorExports = Object.fromEntries(schemaIds.map((schemaId) => {
  const schemaName = schemaId.slice("urn:nmr-gui:generated:".length);
  return [`validate${schemaName}`, schemaId];
}));
for (const [exportName, { schemaId }] of Object.entries(model.inlineValidatorSchemas)) {
  validatorExports[exportName] = schemaId;
}
outputs.set(
  "validators.js",
  `${asEsm(standaloneCode(ajv, validatorExports)).trimEnd()}\n`
);
outputs.set(
  "validators.d.ts",
  renderValidatorDeclarations(
    schemaIds.map((schemaId) => schemaId.slice("urn:nmr-gui:generated:".length)),
    Object.entries(model.inlineValidatorSchemas).sort(([left], [right]) => left.localeCompare(right))
  )
);
for (const schemaId of schemaIds) {
  const schemaName = schemaId.slice("urn:nmr-gui:generated:".length);
  const facts = model.schemaFacts[schemaName];
  if (Object.keys(facts).length > 0) {
    outputs.set(`schema-${schemaName}.ts`, renderSchemaFacts(facts));
  }
}

if (checkOnly) {
  const stale = [];
  const actualNames = await generatedFileNames();
  for (const name of new Set([...outputs.keys(), ...actualNames])) {
    const expected = outputs.get(name);
    if (expected === undefined) {
      stale.push(resolve(outputDirectory, name));
      continue;
    }
    const actual = await readFile(resolve(outputDirectory, name), "utf8")
      .catch(() => undefined);
    if (actual !== expected) stale.push(resolve(outputDirectory, name));
  }
  if (stale.length > 0) {
    throw new Error(
      `Generated API contract artifacts are stale:\n${stale.sort().join("\n")}\n` +
        "Run make api-contract/generate from the repository root."
    );
  }
} else {
  for (const name of await generatedFileNames()) {
    if (!outputs.has(name)) await unlink(resolve(outputDirectory, name));
  }
  for (const [name, contents] of outputs) {
    await replaceFile(resolve(outputDirectory, name), contents);
  }
}

async function generatedFileNames() {
  const entries = await readdir(outputDirectory, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile() || entry.isSymbolicLink()) {
      throw new Error(`Generated API contract output is unsafe: ${entry.name}`);
    }
  }
  return entries.map((entry) => entry.name).sort();
}

function asEsm(source) {
  const converted = source.replace(
    /const (\w+) = require\("([^"]+)"\)((?:(?:\.[A-Za-z_$][A-Za-z0-9_$]*)|(?:\["[^"]+"\]))*);/g,
    (_match, binding, specifier, propertyPath) =>
      `import * as ${binding}Module from ${JSON.stringify(`${specifier}.js`)};const ${binding} = ${binding}Module${propertyPath};`
  );
  if (converted.includes("require(")) {
    const dependencies = [...converted.matchAll(/require\([^;]+/g)]
      .map(([dependency]) => dependency)
      .join("\n");
    throw new Error(
      `Ajv emitted an unsupported CommonJS runtime dependency:\n${dependencies}`
    );
  }
  return converted;
}

async function replaceFile(path, contents) {
  const temporary = `${path}.tmp`;
  await writeFile(temporary, contents, { encoding: "utf8", mode: 0o644 });
  try {
    await rename(temporary, path);
  } catch (error) {
    await unlink(temporary).catch(() => undefined);
    throw error;
  }
}

function parseOptions(arguments_) {
  const options = { check: false, snapshot: undefined, output: undefined };
  for (let index = 0; index < arguments_.length; index += 1) {
    const argument = arguments_[index];
    if (argument === "--check") {
      options.check = true;
      continue;
    }
    if (argument === "--snapshot" || argument === "--output") {
      const value = arguments_[index + 1];
      if (value === undefined || value.startsWith("--")) {
        throw new Error(`${argument} requires a path.`);
      }
      const key = argument === "--snapshot" ? "snapshot" : "output";
      if (options[key] !== undefined) throw new Error(`${argument} may be specified only once.`);
      options[key] = value;
      index += 1;
      continue;
    }
    throw new Error(`Unknown argument ${argument}.`);
  }
  return options;
}
