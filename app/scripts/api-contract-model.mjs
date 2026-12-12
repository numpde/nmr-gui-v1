import { createHash } from "node:crypto";

// Derive every supported browser contract fact from the OpenAPI snapshot.
// Unsupported protocol meaning fails here instead of being silently omitted
// from generated runtime code.

const HTTP_METHODS = [
  "delete", "get", "head", "options", "patch", "post", "put", "trace"
];
const SUPPORTED_HTTP_METHODS = new Set(["delete", "get", "patch", "post", "put"]);
const LOCAL_SCHEMA_REF = /^#\/components\/schemas\/([^/]+)$/;
const SAFE_GENERATED_IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const ROOT_NMR_EXTENSIONS = new Set([
  "x-nmr-request-body-delivery-timeout-seconds",
  "x-nmr-request-signature-profile"
]);
const OPERATION_NMR_EXTENSIONS = new Set([
  "x-nmr-authorization-actions",
  "x-nmr-max-query-bytes",
  "x-nmr-max-request-body-bytes",
  "x-nmr-max-response-bytes",
  "x-nmr-outcome-certainty",
  "x-nmr-request-schema-id",
  "x-nmr-requires-content-digest",
  "x-nmr-response-schema-id",
  "x-nmr-route-name",
  "x-nmr-specification-schema-id"
]);
const SIGNATURE_PROFILE_KEYS = [
  "algorithm", "body_covered_components", "bodyless_covered_components",
  "content_digest", "keyid", "maximum_clock_skew_seconds",
  "maximum_signature_lifetime_seconds", "minimum_nonce_bytes",
  "nonce_encoding", "optional_covered_components", "profile_tag",
  "required_parameters", "retry_rule", "signature_label_rule", "target_rule",
  "transport_and_authority_rule"
];
const BODY_COVERED_COMPONENTS = [
  "@method", "@authority", "@path", "@query", "content-type", "content-digest"
];
const BODYLESS_COVERED_COMPONENTS = ["@method", "@authority", "@path", "@query"];
const REQUIRED_SIGNATURE_PARAMETERS = ["created", "expires", "keyid", "nonce", "tag"];

export function buildApiContractModel(document) {
  const schemas = document?.components?.schemas;
  if (!isRecord(schemas)) {
    throw new Error("OpenAPI snapshot must define component schemas.");
  }
  for (const name of Object.keys(schemas)) {
    if (!SAFE_GENERATED_IDENTIFIER.test(name)) {
      throw new Error(`OpenAPI snapshot has unsafe component schema name ${name}.`);
    }
  }

  const schemaIds = indexSchemaIds(schemas);
  const root = readRootContract(document);
  const inlineValidatorSchemas = {};
  const problemProfile = { requestIdSchema: undefined, detailSchema: undefined };

  const discovered = discoverOperations(document);
  const operations = [...discovered.keys()]
    .sort()
    .map((operationId) => readOperation(
      discovered,
      schemas,
      schemaIds,
      root,
      inlineValidatorSchemas,
      problemProfile,
      operationId
    ));
  const schemaNames = Object.keys(schemas).sort();
  const validatorSchemas = Object.fromEntries(
    schemaNames.map((name) => [
      schemaUrn(name),
      generatedSchema(name, schemas[name])
    ])
  );
  const schemaFacts = Object.fromEntries(
    schemaNames.map((name) => [name, readSchemaFacts(name, schemas[name])])
  );
  const problem = finalizeProblemProfile(problemProfile);
  inlineValidatorSchemas.validateProblemRequestId = Object.freeze({
    schemaId: "urn:nmr-gui:generated-problem:request-id",
    schema: {
      $id: "urn:nmr-gui:generated-problem:request-id",
      ...projectSchema(problemProfile.requestIdSchema)
    },
    valueType: "string"
  });

  return Object.freeze({
    operations,
    root: Object.freeze({
      ...root,
      responseCacheControl: "no-store",
      problem
    }),
    schemaFacts,
    validatorSchemas,
    inlineValidatorSchemas
  });
}

function indexSchemaIds(schemas) {
  const indexed = new Map();
  for (const [name, schema] of Object.entries(schemas)) {
    if (!isRecord(schema)) {
      throw new Error(`OpenAPI snapshot component ${name} must be a schema object.`);
    }
    const schemaId = schema["x-nmr-schema-id"];
    if (schemaId === undefined) continue;
    if (typeof schemaId !== "string" || schemaId.length === 0) {
      throw new Error(`${name} has an invalid x-nmr-schema-id assertion.`);
    }
    const existing = indexed.get(schemaId);
    if (existing !== undefined) {
      throw new Error(`OpenAPI schema ID ${schemaId} is shared by ${existing} and ${name}.`);
    }
    indexed.set(schemaId, name);
  }
  return indexed;
}

function readRootContract(document) {
  rejectUnknownNmrExtensions(document, ROOT_NMR_EXTENSIONS, "OpenAPI root");
  const header = document?.components?.headers?.NmrApiTopology;
  const headerSchema = header?.schema;
  if (!isRecord(header) || header.required !== true || !isRecord(headerSchema) ||
      headerSchema.type !== "string" || !Array.isArray(headerSchema.enum) ||
      headerSchema.enum.length === 0 ||
      !headerSchema.enum.every((value) => typeof value === "string" && value.length > 0) ||
      new Set(headerSchema.enum).size !== headerSchema.enum.length) {
    throw new Error("OpenAPI NmrApiTopology header must publish a required string enum.");
  }
  const schemes = document?.components?.securitySchemes;
  if (!isRecord(schemes) ||
      !isSignatureHeaderScheme(schemes.NmrSignature, "Signature") ||
      !isSignatureHeaderScheme(schemes.NmrSignatureInput, "Signature-Input") ||
      !isSignatureRequirement(document.security)) {
    throw new Error("OpenAPI root must publish the NMR HTTP signature requirement.");
  }
  const signatureProfile = readSignatureProfile(
    document["x-nmr-request-signature-profile"]
  );
  return Object.freeze({
    topology: Object.freeze({
      headerName: "Nmr-Api-Topology",
      values: Object.freeze([...headerSchema.enum])
    }),
    signatureProfile,
    requestBodyDeliveryTimeoutSeconds: requirePositiveInteger(
      document["x-nmr-request-body-delivery-timeout-seconds"],
      "OpenAPI x-nmr-request-body-delivery-timeout-seconds"
    )
  });
}

function readSignatureProfile(value) {
  const description = "OpenAPI x-nmr-request-signature-profile";
  if (!isRecord(value) || !sameStringSet(Object.keys(value), SIGNATURE_PROFILE_KEYS) ||
      value.algorithm !== "ed25519" ||
      !sameJson(value.body_covered_components, BODY_COVERED_COMPONENTS) ||
      !sameJson(value.bodyless_covered_components, BODYLESS_COVERED_COMPONENTS) ||
      value.content_digest !== "sha-256 RFC 9530 binary content digest" ||
      value.nonce_encoding !== "base64url-no-padding" ||
      !sameJson(value.optional_covered_components, ["range"]) ||
      !sameJson(value.required_parameters, REQUIRED_SIGNATURE_PARAMETERS)) {
    throw new Error(`${description} contains signing behavior this client does not support.`);
  }
  for (const name of [
    "retry_rule", "signature_label_rule", "target_rule", "transport_and_authority_rule"
  ]) {
    if (typeof value[name] !== "string" || value[name].length === 0) {
      throw new Error(`${description}.${name} must be non-empty explanatory text.`);
    }
  }
  if (!isRecord(value.keyid) ||
      !sameStringSet(Object.keys(value.keyid), ["maximum_characters", "pattern"]) ||
      typeof value.keyid.pattern !== "string" || value.keyid.pattern.length === 0) {
    throw new Error(`${description}.keyid must publish a maximum and pattern.`);
  }
  try {
    new RegExp(value.keyid.pattern, "u");
  } catch {
    throw new Error(`${description}.keyid.pattern must be a valid regular expression.`);
  }
  const maximumCharacters = requirePositiveInteger(
    value.keyid.maximum_characters,
    `${description}.keyid.maximum_characters`
  );
  const maximumLifetime = requirePositiveInteger(
    value.maximum_signature_lifetime_seconds,
    `${description}.maximum_signature_lifetime_seconds`
  );
  const minimumNonceBytes = requirePositiveInteger(
    value.minimum_nonce_bytes,
    `${description}.minimum_nonce_bytes`
  );
  requirePositiveInteger(
    value.maximum_clock_skew_seconds,
    `${description}.maximum_clock_skew_seconds`
  );
  if (typeof value.profile_tag !== "string" || !/^[\x20-\x7e]+$/.test(value.profile_tag)) {
    throw new Error(`${description}.profile_tag must be a non-empty printable ASCII string.`);
  }
  return Object.freeze({
    body_covered_components: Object.freeze([...BODY_COVERED_COMPONENTS]),
    bodyless_covered_components: Object.freeze([...BODYLESS_COVERED_COMPONENTS]),
    keyid: Object.freeze({
      maximum_characters: maximumCharacters,
      pattern: value.keyid.pattern
    }),
    maximum_signature_lifetime_seconds: maximumLifetime,
    minimum_nonce_bytes: minimumNonceBytes,
    profile_tag: value.profile_tag
  });
}

function isSignatureHeaderScheme(value, name) {
  return isRecord(value) && value.type === "apiKey" && value.in === "header" &&
    value.name === name;
}

function isSignatureRequirement(value) {
  return Array.isArray(value) && value.length === 1 && isRecord(value[0]) &&
    sameStringSet(Object.keys(value[0]), ["NmrSignature", "NmrSignatureInput"]) &&
    Array.isArray(value[0].NmrSignature) && value[0].NmrSignature.length === 0 &&
    Array.isArray(value[0].NmrSignatureInput) && value[0].NmrSignatureInput.length === 0;
}

function freezeJson(value) {
  if (Array.isArray(value)) return Object.freeze(value.map(freezeJson));
  if (!isRecord(value)) return value;
  return Object.freeze(Object.fromEntries(
    Object.entries(value).map(([name, child]) => [name, freezeJson(child)])
  ));
}

function sameJson(left, right) {
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left) && Array.isArray(right) &&
      left.length === right.length &&
      left.every((value, index) => sameJson(value, right[index]));
  }
  if (isRecord(left) || isRecord(right)) {
    if (!isRecord(left) || !isRecord(right)) return false;
    const leftKeys = Object.keys(left).sort();
    const rightKeys = Object.keys(right).sort();
    return leftKeys.length === rightKeys.length &&
      leftKeys.every((key, index) => key === rightKeys[index] &&
        sameJson(left[key], right[key]));
  }
  return left === right;
}

/**
 * Preserve JSON Schema 2020-12 `$ref` siblings for a type generator that drops
 * them. Replacing only the reference keyword with an equivalent applicator
 * keeps every sibling at its original evaluation scope.
 */
export function projectOpenApiForTypeGeneration(document) {
  const projected = structuredClone(document);
  const componentSchemas = projected?.components?.schemas;
  if (!isRecord(componentSchemas)) {
    throw new Error("OpenAPI snapshot must define component schemas.");
  }
  for (const [name, schema] of Object.entries(componentSchemas)) {
    componentSchemas[name] = projectSchemaReferenceSiblings(schema);
  }
  projectNamedSchemaFields(projected);
  return projected;
}

function projectNamedSchemaFields(value) {
  if (Array.isArray(value)) {
    value.forEach(projectNamedSchemaFields);
    return;
  }
  if (!isRecord(value)) return;
  for (const [name, child] of Object.entries(value)) {
    if (name === "schema") {
      value[name] = projectSchemaReferenceSiblings(child);
    } else {
      projectNamedSchemaFields(child);
    }
  }
}

function projectSchemaReferenceSiblings(value) {
  if (Array.isArray(value)) return value.map(projectSchemaReferenceSiblings);
  if (!isRecord(value)) return value;
  const projected = Object.fromEntries(
    Object.entries(value).map(([key, child]) => [key, projectSchemaReferenceSiblings(child)])
  );
  if (typeof projected.$ref !== "string" || Object.keys(projected).length === 1) {
    return projected;
  }
  const { $ref, ...siblings } = projected;
  return { allOf: [{ $ref }], ...siblings };
}

/** Admit API-owned display metadata before any generated output is published. */
export function validateProviderConditionCatalog(value, validateCode) {
  const invalid = () => new Error("API provider condition catalog is missing or unsupported.");
  if (!isRecord(value) || !sameStringSet(Object.keys(value), ["version", "conditions"]) ||
      value.version !== 1 || !isRecord(value.conditions) ||
      !sameStringSet(Object.keys(value.conditions), ["retrying", "reconciling", "held"])) {
    throw invalid();
  }
  const codes = new Set();
  for (const entry of Object.values(value.conditions)) {
    if (!isRecord(entry) || !sameStringSet(Object.keys(entry), ["code", "message", "next_action"]) ||
        !validateCode(entry.code) ||
        typeof entry.message !== "string" || entry.message.trim().length === 0 ||
        typeof entry.next_action !== "string" || entry.next_action.trim().length === 0 ||
        codes.has(entry.code)) throw invalid();
    codes.add(entry.code);
  }
}

function readSchemaFacts(name, schema) {
  if (!isRecord(schema)) {
    throw new Error(`OpenAPI snapshot component ${name} must be a schema object.`);
  }
  return Object.freeze({
    ...(schema.type === undefined ? {} : { type: schema.type }),
    ...(schema.minLength === undefined ? {} : { minLength: schema.minLength }),
    ...(schema.maxLength === undefined ? {} : { maxLength: schema.maxLength }),
    ...(schema.format === undefined ? {} : { format: schema.format }),
    ...(schema.maximum === undefined ? {} : { maximum: schema.maximum }),
    ...(schema.maxItems === undefined ? {} : { maxItems: schema.maxItems }),
    ...(schema.uniqueItems === undefined ? {} : { uniqueItems: schema.uniqueItems }),
    ...(schema.enum === undefined ? {} : { enum: schema.enum }),
    ...(schema.const === undefined ? {} : { const: schema.const }),
    ...(schema.pattern === undefined ? {} : { pattern: schema.pattern }),
    ...(schema.not?.pattern === undefined ? {} : { excludedPattern: schema.not.pattern }),
    ...(schema["x-nmr-max-utf8-bytes"] === undefined
      ? {}
      : { maxUtf8Bytes: schema["x-nmr-max-utf8-bytes"] }),
    ...(schema["x-nmr-schema-id"] === undefined
      ? {}
      : { schemaId: schema["x-nmr-schema-id"] }),
    ...(schema["x-nmr-forbidden-fields"] === undefined
      ? {}
      : { forbiddenFields: schema["x-nmr-forbidden-fields"] }),
    ...(schema["x-nmr-provider-conditions"] === undefined
      ? {}
      : { providerConditions: schema["x-nmr-provider-conditions"] })
  });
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
      if (!SUPPORTED_HTTP_METHODS.has(method)) {
        throw new Error(
          `${method.toUpperCase()} ${path} uses an HTTP method unsupported by the GUI transport.`
        );
      }
      const operationId = operation.operationId;
      if (
        typeof operationId !== "string" ||
        !SAFE_GENERATED_IDENTIFIER.test(operationId)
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

function readOperation(
  discovered,
  schemas,
  schemaIds,
  root,
  inlineValidatorSchemas,
  problemProfile,
  operationId
) {
  const found = discovered.get(operationId);
  if (found === undefined) {
    throw new Error(`OpenAPI snapshot does not define operationId ${operationId}.`);
  }
  rejectUnknownNmrExtensions(
    found.operation,
    OPERATION_NMR_EXTENSIONS,
    `${operationId} operation`
  );
  const allResponses = found.operation.responses;
  if (!isRecord(allResponses)) {
    throw new Error(`${operationId} must define responses.`);
  }
  const declaredStatuses = Object.keys(allResponses);
  if (declaredStatuses.length === 0 || declaredStatuses.some((status) => !/^[1-5][0-9]{2}$/.test(status))) {
    throw new Error(`${operationId} responses must use concrete HTTP status codes.`);
  }
  for (const [status, response] of Object.entries(allResponses)) {
    requireResponseHeaders(operationId, status, response, /^2/.test(status));
  }
  const responses = Object.entries(allResponses)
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
  const requestSchema = readNamedSchemaIdentity(
    found.operation["x-nmr-request-schema-id"],
    schemaIds,
    `${operationId} x-nmr-request-schema-id`
  );
  if (request.kind === "json" && requestSchema?.schemaName !== request.schemaName) {
    throw new Error(`${operationId} request body and named request schema disagree.`);
  }
  const specificationSchema = readNamedSchemaIdentity(
    found.operation["x-nmr-specification-schema-id"],
    schemaIds,
    `${operationId} x-nmr-specification-schema-id`
  );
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
  const routeName = found.operation["x-nmr-route-name"];
  if (typeof routeName !== "string" || !/^[a-z][a-z0-9_]*$/.test(routeName)) {
    throw new Error(`${operationId} must publish a lowercase x-nmr-route-name identifier.`);
  }
  const effectiveSecurity = found.operation.security ?? [{ NmrSignature: [], NmrSignatureInput: [] }];
  if (!isSignatureRequirement(effectiveSecurity)) {
    throw new Error(`${operationId} must use the NMR HTTP signature requirement.`);
  }
  const problems = readProblemResponses(
    operationId,
    allResponses,
    inlineValidatorSchemas,
    problemProfile
  );
  return Object.freeze({
    operationId,
    routeName,
    method: found.method,
    path: found.path,
    schemaId,
    ...(requestSchema === undefined ? {} : { requestSchema }),
    ...(specificationSchema === undefined ? {} : { specificationSchema }),
    pagination,
    request,
    requiresNmrHttpSignatures: true,
    topology: Object.freeze({
      ...root.topology,
      requiredStatuses: Object.freeze(declaredStatuses.map(Number).sort((a, b) => a - b))
    }),
    problems,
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

function readNamedSchemaIdentity(value, schemaIds, description) {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`${description} must be a non-empty string.`);
  }
  const schemaName = schemaIds.get(value);
  if (schemaName === undefined) {
    throw new Error(`${description} references unknown schema ID ${value}.`);
  }
  return Object.freeze({ schemaId: value, schemaName });
}

function requireResponseHeaders(operationId, status, response, success) {
  if (!isRecord(response) || !isRecord(response.headers)) {
    throw new Error(`${operationId} ${status} response must publish standard headers.`);
  }
  const expected = success
    ? ["Cache-Control", "Nmr-Api-Topology"]
    : ["Cache-Control", "Nmr-Api-Topology", "X-Request-ID"];
  if (!sameStringSet(Object.keys(response.headers), expected) ||
      !isNoStoreHeader(response.headers["Cache-Control"]) ||
      !isRecord(response.headers["Nmr-Api-Topology"]) ||
      !sameStringSet(Object.keys(response.headers["Nmr-Api-Topology"]), ["$ref"]) ||
      response.headers["Nmr-Api-Topology"].$ref !== "#/components/headers/NmrApiTopology") {
    throw new Error(`${operationId} ${status} response must publish standard headers.`);
  }
  if (!success && !isRecord(response.headers["X-Request-ID"]?.schema)) {
    throw new Error(`${operationId} ${status} response must publish X-Request-ID schema.`);
  }
}

function isNoStoreHeader(value) {
  return isRecord(value) && isRecord(value.schema) &&
    sameStringSet(Object.keys(value.schema), ["const", "type"]) &&
    value.schema.const === "no-store" && value.schema.type === "string";
}

function readProblemResponses(
  operationId,
  responses,
  inlineValidatorSchemas,
  problemProfile
) {
  const problems = Object.entries(responses)
    .filter(([status]) => !/^2/.test(status))
    .sort(([left], [right]) => Number(left) - Number(right))
    .map(([status, response]) => readProblemResponse(
      operationId,
      Number(status),
      response,
      inlineValidatorSchemas,
      problemProfile
    ));
  if (problems.length === 0) {
    throw new Error(`${operationId} must publish at least one Problem response.`);
  }
  return Object.freeze(problems);
}

function readProblemResponse(
  operationId,
  status,
  response,
  inlineValidatorSchemas,
  problemProfile
) {
  if (status < 400 || status > 599 || !isRecord(response) ||
      typeof response.description !== "string" || !isRecord(response.content) ||
      !sameStringSet(Object.keys(response.content), ["application/problem+json"])) {
    throw new Error(`${operationId} ${status} must publish one Problem JSON response.`);
  }
  const representation = response.content["application/problem+json"];
  const schema = isRecord(representation) ? representation.schema : undefined;
  if (!isRecord(representation) ||
      !sameStringSet(Object.keys(representation), ["schema"]) ||
      !isRecord(schema)) {
    throw new Error(`${operationId} ${status} must publish one Problem JSON schema.`);
  }
  const requestIdSchema = response.headers["X-Request-ID"].schema;
  collectSharedProblemSchema(problemProfile, "requestIdSchema", requestIdSchema);
  const variants = isRecord(schema.properties)
    ? [schema]
    : Array.isArray(schema.oneOf) ? schema.oneOf : [schema];
  if (variants.length === 0) {
    throw new Error(`${operationId} ${status} Problem schema has no variants.`);
  }
  const types = [];
  for (const variant of variants) {
    if (!isRecord(variant) || !isRecord(variant.properties) ||
        variant.properties.status?.const !== status ||
        typeof variant.properties.type?.const !== "string" ||
        typeof variant.properties.title?.const !== "string" ||
        !sameJson(variant.properties.request_id, requestIdSchema)) {
      throw new Error(`${operationId} ${status} Problem variant is inconsistent with its response.`);
    }
    types.push(variant.properties.type.const);
    if (variant.properties.detail !== undefined) {
      collectSharedProblemSchema(
        problemProfile,
        "detailSchema",
        variant.properties.detail
      );
    }
  }
  if (new Set(types).size !== types.length) {
    throw new Error(`${operationId} ${status} Problem variants repeat a type.`);
  }
  validateContractExtensions(`${operationId} ${status} Problem`, schema);
  const validationSchema = stripSchemaAnnotations(projectSchema(schema));
  const fingerprint = createHash("sha256")
    .update(JSON.stringify(validationSchema))
    .digest("hex");
  const exportName = `validateProblem${status}_${fingerprint}`;
  const schemaId = `urn:nmr-gui:generated-problem:${status}:${fingerprint}`;
  const generatedValidator = Object.freeze({
    schemaId,
    schema: { $id: schemaId, ...validationSchema },
    valueType: "record"
  });
  const existingValidator = inlineValidatorSchemas[exportName];
  if (existingValidator !== undefined &&
      !sameJson(existingValidator, generatedValidator)) {
    throw new Error(`${operationId} ${status} Problem validator identity collided.`);
  }
  inlineValidatorSchemas[exportName] ??= generatedValidator;
  return Object.freeze({ status, validatorExportName: exportName });
}

function stripSchemaAnnotations(value) {
  if (Array.isArray(value)) return value.map(stripSchemaAnnotations);
  if (!isRecord(value)) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([name]) => !["$comment", "default", "description", "examples"].includes(name))
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([name, child]) => [name, stripSchemaAnnotations(child)])
  );
}

function collectSharedProblemSchema(profile, name, schema) {
  if (!isRecord(schema)) throw new Error(`Problem ${name} must be a schema object.`);
  if (profile[name] === undefined) {
    profile[name] = structuredClone(schema);
    return;
  }
  if (!sameJson(profile[name], schema)) {
    throw new Error(`Problem responses must share one ${name}.`);
  }
}

function finalizeProblemProfile(profile) {
  if (!isRecord(profile.requestIdSchema) || !isRecord(profile.detailSchema)) {
    throw new Error("Problem responses must publish shared request ID and detail schemas.");
  }
  return Object.freeze({
    cacheControl: "no-store",
    contentType: "application/problem+json",
    requestId: freezeJson(profile.requestIdSchema),
    detail: freezeJson(profile.detailSchema)
  });
}

function rejectUnknownNmrExtensions(value, allowed, description) {
  if (!isRecord(value)) return;
  const unknown = Object.keys(value).find(
    (name) => name.startsWith("x-nmr-") && !allowed.has(name)
  );
  if (unknown !== undefined) {
    throw new Error(`${description} contains unsupported contract assertion ${unknown}.`);
  }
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
