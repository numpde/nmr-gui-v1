export function renderOperation(operation) {
  const validatorNames = [...new Set([
    ...operation.validators.map(({ exportName }) => exportName),
    ...operation.problems.map(({ validatorExportName }) => validatorExportName)
  ])];
  const imports = validatorNames.length === 0
    ? ""
    : `import { ${validatorNames.join(", ")} } from "./validators.js";`;
  const fields = [
    `operationId: ${JSON.stringify(operation.operationId)}`,
    `routeName: ${JSON.stringify(operation.routeName)}`,
    `method: ${JSON.stringify(operation.method.toUpperCase())}`,
    `pathTemplate: ${JSON.stringify(operation.path)}`,
    `requiresNmrHttpSignatures: ${operation.requiresNmrHttpSignatures}`
  ];
  if (operation.schemaId !== undefined) {
    fields.push(`responseSchemaId: ${JSON.stringify(operation.schemaId)}`);
  }
  if (operation.pagination !== undefined) {
    fields.push(`pagination: Object.freeze(${JSON.stringify(operation.pagination)})`);
  }
  if (operation.requestSchema !== undefined) {
    fields.push(`requestSchema: Object.freeze(${JSON.stringify(operation.requestSchema)})`);
  }
  if (operation.specificationSchema !== undefined) {
    fields.push(`specificationSchema: Object.freeze(${JSON.stringify(operation.specificationSchema)})`);
  }
  fields.push(operation.request.kind === "json"
    ? `request: Object.freeze({ kind: "json", schemaName: ${JSON.stringify(operation.request.schemaName)}, validate: validate${operation.request.schemaName} })`
    : `request: Object.freeze({ kind: "empty" })`
  );
  fields.push(
    `maxQueryBytes: ${operation.maxQueryBytes}`,
    `maxRequestBodyBytes: ${operation.maxRequestBodyBytes}`,
    `maxResponseBytes: ${operation.maxResponseBytes}`,
    `authorizationActions: Object.freeze(${JSON.stringify(operation.authorizationActions)})`
  );
  if (operation.outcomeCertainty !== undefined) {
    fields.push(`outcomeCertainty: Object.freeze(${JSON.stringify(operation.outcomeCertainty)})`);
  }
  fields.push(`topology: Object.freeze({ headerName: ${JSON.stringify(operation.topology.headerName)}, values: Object.freeze(${JSON.stringify(operation.topology.values)}), requiredStatuses: Object.freeze(${JSON.stringify(operation.topology.requiredStatuses)}) })`);
  const problems = operation.problems.map((problem) =>
    `    Object.freeze({ status: ${problem.status}, validate: ${problem.validatorExportName} })`
  ).join(",\n");
  fields.push(`problems: Object.freeze([\n${problems}\n  ])`);
  const successes = operation.successes.map((success) => success.kind === "empty"
    ? `    Object.freeze({ status: ${success.status}, kind: "empty" })`
    : `    Object.freeze({ status: ${success.status}, kind: "json", schemaName: ${JSON.stringify(success.schemaName)}, validate: validate${success.schemaName} })`
  ).join(",\n");
  fields.push(`successes: Object.freeze([\n${successes}\n  ])`);
  return `${imports}\n\nexport const operation = Object.freeze({\n${fields.map((field) => `  ${field}`).join(",\n")}\n});\n`;
}

export function renderValidatorDeclarations(schemaNames, inlineValidators) {
  const declarations = schemaNames.map((schemaName) =>
    `export declare const validate${schemaName}: (value: unknown) => value is components["schemas"][${JSON.stringify(schemaName)}];`
  );
  const inlineDeclarations = inlineValidators.map(([name, validator]) =>
    `export declare const ${name}: (value: unknown) => value is ${validator.valueType === "string" ? "string" : "Record<string, unknown>"};`
  );
  return `import type { components } from "./public-api";\n\n${[...declarations, ...inlineDeclarations].join("\n")}\n`;
}

export function renderSchemaFacts(facts) {
  return `export const schema = Object.freeze(${JSON.stringify(facts)} as const);\n`;
}

export function renderRootContract(root) {
  return `export const rootContract = Object.freeze(${JSON.stringify(root)} as const);\n`;
}
