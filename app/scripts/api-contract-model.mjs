const HTTP_METHODS = [
  "delete", "get", "head", "options", "patch", "post", "put", "trace"
];
const LOCAL_SCHEMA_REF = /^#\/components\/schemas\/([^/]+)$/;

export function buildApiContractModel(document) {
  const schemas = document?.components?.schemas;
  if (!isRecord(schemas)) {
    throw new Error("OpenAPI snapshot must define component schemas.");
  }

  const discovered = discoverOperations(document);
  const operations = [...discovered.keys()]
    .sort()
    .map((operationId) => readOperation(discovered, schemas, operationId));
  const responseSchemaNames = operations.flatMap((operation) =>
    operation.validators.map((validator) => validator.schemaName)
  );
  const schemaNames = referencedSchemaNames(
    schemas,
    responseSchemaNames
  );
  const validatorSchemas = Object.fromEntries(
    schemaNames.map((name) => [
      schemaUrn(name),
      generatedSchema(name, schemas[name])
    ])
  );

  return Object.freeze({ operations, validatorSchemas });
}

function discoverOperations(document) {
  if (!isRecord(document?.paths)) {
    throw new Error("OpenAPI snapshot must define paths.");
  }
  const operations = new Map();
  for (const path of Object.keys(document.paths).sort()) {
    const pathItem = document.paths[path];
    if (!isRecord(pathItem)) continue;
    for (const method of HTTP_METHODS) {
      const operation = pathItem[method];
      if (!isRecord(operation)) continue;
      const operationId = operation.operationId;
      if (
        typeof operationId !== "string" ||
        !/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(operationId)
      ) {
        throw new Error(`${method.toUpperCase()} ${path} has an unsafe operationId.`);
      }
      if (operations.has(operationId)) {
        throw new Error(`OpenAPI snapshot repeats operationId ${operationId}.`);
      }
      operations.set(operationId, { method, path, operation });
    }
  }
  return operations;
}

function readOperation(discovered, schemas, operationId) {
  const found = discovered.get(operationId);
  if (found === undefined) {
    throw new Error(`OpenAPI snapshot does not define operationId ${operationId}.`);
  }
  const responses = Object.entries(found.operation.responses ?? {})
    .filter(([status]) => /^2\d\d$/.test(status))
    .sort(([left], [right]) => Number(left) - Number(right))
    .map(([status, response]) => readSuccessResponse(
      operationId,
      Number(status),
      response
    ));
  if (responses.length === 0) {
    throw new Error(`${operationId} must define an explicit success response.`);
  }
  const request = readRequest(operationId, found.operation, schemas);
  const responseSchemaNames = [...new Set(
    responses.flatMap(({ schemaName }) => schemaName === undefined ? [] : [schemaName])
  )];
  const schemaNames = [...new Set([
    ...responseSchemaNames,
    ...(request.kind === "json" ? [request.schemaName] : [])
  ])];
  const validators = schemaNames.map((schemaName) => {
    if (!isRecord(schemas[schemaName])) {
      throw new Error(`${operationId} references missing schema ${schemaName}.`);
    }
    const statuses = responses
      .filter((response) => response.schemaName === schemaName)
      .map((response) => response.status);
    return Object.freeze({
      exportName: validatorExportName(schemaName),
      schemaName,
      statuses
    });
  });
  const responseSchema = responseSchemaNames.length === 1
    ? schemas[responseSchemaNames[0]]
    : undefined;
  const schemaId = responseSchema === undefined
    ? undefined
    : requireSchemaId(responseSchema, responseSchemaNames[0]);
  if (
    schemaId !== undefined &&
    found.operation["x-nmr-response-schema-id"] !== schemaId
  ) {
    throw new Error(`${operationId} response schema ID does not match its schema.`);
  }
  const pagination = responseSchema === undefined
    ? undefined
    : readPagination(found.operation, responseSchema, operationId);
  return Object.freeze({
    operationId,
    method: found.method,
    path: found.path,
    schemaId,
    pagination,
    request,
    maxQueryBytes: requireNonNegativeInteger(
      found.operation["x-nmr-max-query-bytes"],
      `${operationId} x-nmr-max-query-bytes`
    ),
    maxRequestBodyBytes: requireNonNegativeInteger(
      found.operation["x-nmr-max-request-body-bytes"],
      `${operationId} x-nmr-max-request-body-bytes`
    ),
    maxResponseBytes: requirePositiveInteger(
      found.operation["x-nmr-max-response-bytes"],
      `${operationId} x-nmr-max-response-bytes`
    ),
    authorizationActions: Object.freeze(
      found.operation["x-nmr-authorization-actions"] === undefined
        ? []
        : requireStringArray(
            found.operation["x-nmr-authorization-actions"],
            `${operationId} x-nmr-authorization-actions`
          )
    ),
    ...readOutcomeCertainty(found.operation, responses, operationId),
    successes: Object.freeze(responses.map(({ status, schemaName }) =>
      Object.freeze(schemaName === undefined
        ? { status, kind: "empty" }
        : { status, kind: "json", schemaName })
    )),
    validators
  });
}

function readRequest(operationId, operation, schemas) {
  const requiresDigest = operation["x-nmr-requires-content-digest"];
  if (operation.requestBody === undefined) {
    if (requiresDigest !== false) {
      throw new Error(`${operationId} must publish a coherent request-body profile.`);
    }
    return Object.freeze({ kind: "empty" });
  }
  if (requiresDigest !== true || !isRecord(operation.requestBody) ||
      !isRecord(operation.requestBody.content)) {
    throw new Error(`${operationId} must publish a coherent request-body profile.`);
  }
  const mediaTypes = Object.keys(operation.requestBody.content);
  if (mediaTypes.length !== 1 || mediaTypes[0] !== "application/json") {
    throw new Error(`${operationId} request body has unsupported media types: ${mediaTypes.join(", ") || "none"}.`);
  }
  const reference = operation.requestBody.content["application/json"]?.schema?.$ref;
  const match = typeof reference === "string" ? reference.match(LOCAL_SCHEMA_REF) : null;
  if (match?.[1] === undefined || !isRecord(schemas[match[1]])) {
    throw new Error(`${operationId} request body must reference one component schema.`);
  }
  return Object.freeze({ kind: "json", schemaName: match[1] });
}

function readOutcomeCertainty(operation, responses, operationId) {
  const value = operation["x-nmr-outcome-certainty"];
  if (value === undefined) return {};
  if (!isRecord(value) || value.otherwise !== "unconfirmed" ||
      !sameStringSet(Object.keys(value), ["committed-statuses", "otherwise", "rejected-statuses"])) {
    throw new Error(`${operationId} must publish closed outcome certainty.`);
  }
  const committedStatuses = requireStatusArray(value["committed-statuses"], `${operationId} committed statuses`);
  const rejectedStatuses = requireStatusArray(value["rejected-statuses"], `${operationId} rejected statuses`);
  const successStatuses = responses.map(({ status }) => status);
  const publishedStatuses = Object.keys(operation.responses ?? {}).map(Number);
  if (committedStatuses.some((status) => !successStatuses.includes(status)) ||
      rejectedStatuses.some((status) => !publishedStatuses.includes(status)) ||
      committedStatuses.some((status) => rejectedStatuses.includes(status))) {
    throw new Error(`${operationId} outcome certainty references undeclared responses.`);
  }
  return {
    outcomeCertainty: Object.freeze({
      committedStatuses: Object.freeze(committedStatuses),
      rejectedStatuses: Object.freeze(rejectedStatuses),
      otherwise: "unconfirmed"
    })
  };
}

function requireStringArray(value, description) {
  if (!Array.isArray(value) || value.length === 0 ||
      !value.every((item) => typeof item === "string" && item.length > 0) ||
      new Set(value).size !== value.length) {
    throw new Error(`${description} must be a non-empty unique string array.`);
  }
  return [...value];
}

function requireStatusArray(value, description) {
  if (!Array.isArray(value) || value.length === 0 ||
      !value.every((status) => Number.isInteger(status) && status >= 100 && status <= 599) ||
      new Set(value).size !== value.length) {
    throw new Error(`${description} must be a non-empty unique status array.`);
  }
  return [...value];
}

function requireNonNegativeInteger(value, description) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`${description} must be a non-negative integer.`);
  return value;
}

function requirePositiveInteger(value, description) {
  if (!Number.isSafeInteger(value) || value < 1) throw new Error(`${description} must be a positive integer.`);
  return value;
}

function sameStringSet(value, expected) {
  return Array.isArray(value) && value.length === expected.length &&
    expected.every((item) => value.includes(item));
}

function readSuccessResponse(operationId, status, response) {
  if (!isRecord(response)) {
    throw new Error(`${operationId} ${status} response must be an object.`);
  }
  if (response.content === undefined) return { status, schemaName: undefined };
  if (!isRecord(response.content)) {
    throw new Error(`${operationId} ${status} response content must be an object.`);
  }
  const mediaTypes = Object.keys(response.content);
  if (mediaTypes.length !== 1 || mediaTypes[0] !== "application/json") {
    throw new Error(
      `${operationId} ${status} success response has unsupported media types: ` +
      `${mediaTypes.join(", ") || "none"}.`
    );
  }
  return {
    status,
    schemaName: jsonSchemaReferenceName(
      response,
      `${operationId} ${status} response`
    )
  };
}

function jsonSchemaReferenceName(response, description) {
  const reference = response?.content?.["application/json"]?.schema?.$ref;
  const match = typeof reference === "string" ? reference.match(LOCAL_SCHEMA_REF) : null;
  if (match?.[1] === undefined) {
    throw new Error(`${description} must reference one component schema.`);
  }
  return match[1];
}

function requireSchemaId(schema, name) {
  const schemaId = schema?.["x-nmr-schema-id"];
  const wireSchemaId = schema?.properties?.schema_id?.const;
  if (
    typeof schemaId !== "string" ||
    schemaId.length === 0 ||
    wireSchemaId !== schemaId
  ) {
    throw new Error(`${name} must publish one consistent schema ID.`);
  }
  return schemaId;
}

function readPagination(operation, responseSchema, operationId) {
  const limit = Array.isArray(operation.parameters)
    ? operation.parameters.find(
        (parameter) =>
          isRecord(parameter) &&
          parameter.in === "query" &&
          parameter.name === "limit"
      )?.schema
    : undefined;
  if (limit === undefined) return undefined;
  const arrayProperties = Object.values(responseSchema?.properties ?? {})
    .filter((property) => isRecord(property) && property.type === "array");
  const maximumItems = arrayProperties.length === 1
    ? arrayProperties[0].maxItems
    : undefined;
  if (
    !Number.isSafeInteger(limit?.default) ||
    limit.default < 1 ||
    !Number.isSafeInteger(limit?.maximum) ||
    limit.maximum < 1 ||
    limit.default > limit.maximum ||
    !Number.isSafeInteger(maximumItems) ||
    maximumItems !== limit.maximum
  ) {
    throw new Error(`${operationId} has incoherent pagination bounds.`);
  }
  return Object.freeze({
    defaultLimit: limit.default,
    maximumLimit: limit.maximum
  });
}

function validatorExportName(schemaName) {
  return `validate${schemaName}`;
}

function referencedSchemaNames(schemas, roots) {
  const names = new Set();
  const pending = [...roots];
  while (pending.length > 0) {
    const name = pending.pop();
    if (name === undefined || names.has(name)) continue;
    const schema = schemas[name];
    if (!isRecord(schema)) {
      throw new Error(`OpenAPI snapshot does not define referenced schema ${name}.`);
    }
    names.add(name);
    visitJson(schema, (value) => {
      if (!isRecord(value) || typeof value.$ref !== "string") return;
      const match = value.$ref.match(LOCAL_SCHEMA_REF);
      if (match?.[1] === undefined) {
        throw new Error(`${name} contains unsupported schema reference ${value.$ref}.`);
      }
      pending.push(match[1]);
    });
  }
  return [...names].sort();
}

function generatedSchema(name, schema) {
  validateContractExtensions(name, schema);
  const projected = projectSchema(schema);
  if (!isRecord(projected)) throw new Error(`${name} is not an object schema.`);
  return { $id: schemaUrn(name), ...projected };
}

function validateContractExtensions(name, schema) {
  visitJson(schema, (value, path) => {
    if (!isRecord(value)) return;
    for (const [extension, assertion] of Object.entries(value)) {
      if (!extension.startsWith("x-nmr-")) continue;
      if (extension === "x-nmr-schema-id") {
        if (
          path.length !== 0 ||
          typeof assertion !== "string" ||
          assertion.length === 0
        ) {
          throw new Error(`${name} has an invalid ${extension} assertion at ${jsonPath(path)}.`);
        }
        continue;
      }
      if (extension === "x-nmr-max-utf8-bytes") {
        if (
          value.type !== "string" ||
          !Number.isSafeInteger(assertion) ||
          assertion < 1
        ) {
          throw new Error(`${name} has an invalid ${extension} assertion at ${jsonPath(path)}.`);
        }
        continue;
      }
      if (extension === "x-nmr-forbidden-fields") {
        if (
          path.length !== 0 ||
          !Array.isArray(assertion) ||
          assertion.length === 0 ||
          !assertion.every((field) => typeof field === "string" && field.length > 0) ||
          new Set(assertion).size !== assertion.length
        ) {
          throw new Error(`${name} has an invalid ${extension} assertion at ${jsonPath(path)}.`);
        }
        continue;
      }
      if (extension === "x-nmr-provider-conditions") {
        if (path.length !== 0 || !isRecord(assertion) || !isRecord(assertion.conditions)) {
          throw new Error(`${name} has an invalid ${extension} assertion at ${jsonPath(path)}.`);
        }
        continue;
      }
      throw new Error(
        `${name} contains unsupported contract assertion ${extension} at ${jsonPath(path)}.`
      );
    }
  });
}

function projectSchema(value) {
  if (Array.isArray(value)) return value.map(projectSchema);
  if (!isRecord(value)) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([name]) =>
        name === "x-nmr-max-utf8-bytes" || !name.startsWith("x-")
      )
      .map(([name, child]) => {
        if (name !== "$ref" || typeof child !== "string") {
          return [name, projectSchema(child)];
        }
        const match = child.match(LOCAL_SCHEMA_REF);
        if (match?.[1] === undefined) {
          throw new Error(`Unsupported schema reference ${child}.`);
        }
        return [name, schemaUrn(match[1])];
      })
  );
}

function schemaUrn(name) {
  return `urn:nmr-gui:generated:${name}`;
}

function visitJson(value, visit, path = []) {
  visit(value, path);
  if (Array.isArray(value)) {
    value.forEach((child, index) => visitJson(child, visit, [...path, index]));
  } else if (isRecord(value)) {
    for (const [name, child] of Object.entries(value)) {
      visitJson(child, visit, [...path, name]);
    }
  }
}

function jsonPath(path) {
  return path.length === 0
    ? "$"
    : `$${path.map((part) =>
        typeof part === "number" ? `[${part}]` : `.${part}`
      ).join("")}`;
}

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
