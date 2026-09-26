export function renderContractMetadata(model) {
  const entries = model.operations.map((operation) => {
    const pagination = operation.pagination === undefined
      ? ""
      : `,\n    pagination: Object.freeze(${JSON.stringify(operation.pagination)})`;
    const schemaId = operation.schemaId === undefined
      ? ""
      : `,\n    responseSchemaId: ${JSON.stringify(operation.schemaId)}`;
    const request = `,\n    request: Object.freeze(${JSON.stringify(operation.request)})`;
    const limits = `,\n    maxQueryBytes: ${operation.maxQueryBytes}` +
      `,\n    maxRequestBodyBytes: ${operation.maxRequestBodyBytes}` +
      `,\n    maxResponseBytes: ${operation.maxResponseBytes}`;
    const authorization = `,\n    authorizationActions: Object.freeze(${JSON.stringify(operation.authorizationActions)})`;
    const outcome = operation.outcomeCertainty === undefined
      ? ""
      : `,\n    outcomeCertainty: Object.freeze(${JSON.stringify(operation.outcomeCertainty)})`;
    const successes = `,\n    successes: Object.freeze(${JSON.stringify(operation.successes)})`;
    return `  ${operation.operationId}: Object.freeze({\n    method: ${JSON.stringify(operation.method.toUpperCase())},\n    pathTemplate: ${JSON.stringify(operation.path)}${schemaId}${pagination}${request}${limits}${authorization}${outcome}${successes}\n  })`;
  });
  return `export const operations = Object.freeze({\n${entries.join(",\n")}\n});\n`;
}

export function renderValidatorDeclarations(model) {
  const declarations = new Map();
  for (const operation of model.operations) {
    for (const validator of operation.validators) {
      declarations.set(
        validator.exportName,
        `export declare const ${validator.exportName}: (\n  value: unknown\n) => value is components["schemas"][${JSON.stringify(validator.schemaName)}];`
      );
    }
  }
  return `import type { components } from "./public-api";\n\n${[...declarations.values()].join("\n\n")}\n`;
}
