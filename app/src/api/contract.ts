import apiContract from "../../../api-contract/nmr_api_public.v1.json";

type PublicApiContract = {
  components?: unknown;
  paths: Record<string, unknown>;
};

type PublicApiOperation = {
  security?: unknown;
  parameters?: unknown;
  "x-nmr-requires-content-digest"?: unknown;
  "x-nmr-max-body-bytes"?: unknown;
  "x-nmr-max-query-bytes"?: unknown;
};

const publicApiContract = apiContract as PublicApiContract;
const JOB_LIST_PATH_TEMPLATE = "/v1/jobs";
const JOB_READ_PATH_TEMPLATE = "/v1/jobs/{job_ref}";
const UNSAFE_PATH_SEGMENT_RE = /[/?#%\\\s]/;
const JOB_LIST_CURSOR_PATTERN = "^[A-Za-z0-9_-]+$";
const JOB_LIST_CURSOR_RE = /^[A-Za-z0-9_-]+$/;

export type ApiOperation = {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  pathTemplate: string;
};

export function getAuthProbeOperation(): ApiOperation {
  const pathItem = publicApiContract.paths[JOB_READ_PATH_TEMPLATE];
  if (!isRecord(pathItem)) {
    throw new Error("API contract does not expose the job-read probe route.");
  }
  const getOperation = pathItem.get;
  if (!isRecord(getOperation)) {
    throw new Error("API contract does not expose the job-read GET operation.");
  }
  const operation = getOperation as PublicApiOperation;
  if (
    !requiresNmrHttpSignatures(operation.security) ||
    operation["x-nmr-requires-content-digest"] !== false ||
    operation["x-nmr-max-body-bytes"] !== 0
  ) {
    throw new Error(
      "API contract job-read probe operation must be signed and bodyless."
    );
  }
  return {
    method: "GET",
    pathTemplate: JOB_READ_PATH_TEMPLATE
  };
}

export function getJobListOperation(): ApiOperation {
  getJobListContractOperation();
  return {
    method: "GET",
    pathTemplate: JOB_LIST_PATH_TEMPLATE
  };
}

function getJobListContractOperation(): PublicApiOperation {
  const pathItem = publicApiContract.paths[JOB_LIST_PATH_TEMPLATE];
  if (!isRecord(pathItem)) {
    throw new Error("API contract does not expose the job-list route.");
  }
  const getOperation = pathItem.get;
  if (!isRecord(getOperation)) {
    throw new Error("API contract does not expose the job-list GET operation.");
  }
  const operation = getOperation as PublicApiOperation;
  if (
    !requiresNmrHttpSignatures(operation.security) ||
    operation["x-nmr-requires-content-digest"] !== false ||
    operation["x-nmr-max-body-bytes"] !== 0 ||
    !isPositiveInteger(operation["x-nmr-max-query-bytes"])
  ) {
    throw new Error(
      "API contract job-list operation must be signed, bodyless, and query-bounded."
    );
  }
  if (!hasRequiredQueryParameter(operation.parameters, "project_ref")) {
    throw new Error(
      "API contract job-list operation must require project_ref in the query."
    );
  }
  if (
    !hasOptionalQueryParameter(operation.parameters, "limit") ||
    !hasOptionalQueryParameter(operation.parameters, "cursor")
  ) {
    throw new Error(
      "API contract job-list operation must keep limit and cursor optional."
    );
  }
  if (!hasCursorTokenParameter(operation.parameters)) {
    throw new Error(
      "API contract job-list operation must expose the cursor token query schema."
    );
  }
  return operation;
}

export function buildJobReadPath(jobRef: string): `/${string}` {
  if (jobRef === "" || UNSAFE_PATH_SEGMENT_RE.test(jobRef)) {
    throw new Error("Job reference is not safe for a route path segment.");
  }
  return JOB_READ_PATH_TEMPLATE.replace("{job_ref}", jobRef) as `/${string}`;
}

export type JobListQuery = {
  projectRef: string;
  limit?: number;
  cursor?: string;
};

export function buildJobListPath(query: JobListQuery): `/${string}` {
  const operation = getJobListContractOperation();
  const projectRef = query.projectRef;
  if (projectRef === "" || projectRef !== projectRef.trim()) {
    throw new Error("Project reference is required for the job-list query.");
  }
  const queryParts = [`project_ref=${encodeQueryComponent(projectRef)}`];
  if (query.limit !== undefined) {
    assertLimitAllowedByContract(operation.parameters, query.limit);
    queryParts.push(`limit=${encodeQueryComponent(String(query.limit))}`);
  }
  if (query.cursor !== undefined) {
    if (!JOB_LIST_CURSOR_RE.test(query.cursor)) {
      throw new Error("Job-list cursor must be an unpadded base64url token.");
    }
    queryParts.push(`cursor=${encodeQueryComponent(query.cursor)}`);
  }
  const queryString = queryParts.join("&");
  const maxQueryBytes = operation["x-nmr-max-query-bytes"];
  if (!isPositiveInteger(maxQueryBytes)) {
    throw new Error("API contract job-list operation must have a query budget.");
  }
  if (byteLength(queryString) > maxQueryBytes) {
    throw new Error("Job-list query exceeds the API contract query budget.");
  }
  return `${JOB_LIST_PATH_TEMPLATE}?${queryString}` as `/${string}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

function encodeQueryComponent(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (character) =>
    `%${character.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

function byteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

function hasRequiredQueryParameter(parameters: unknown, name: string): boolean {
  if (!Array.isArray(parameters)) {
    return false;
  }
  return parameters.some(
    (parameter) =>
      isRecord(parameter) &&
      parameter.name === name &&
      parameter.in === "query" &&
      parameter.required === true
  );
}

function hasOptionalQueryParameter(parameters: unknown, name: string): boolean {
  if (!Array.isArray(parameters)) {
    return false;
  }
  return parameters.some(
    (parameter) =>
      isRecord(parameter) &&
      parameter.name === name &&
      parameter.in === "query" &&
      parameter.required === false
  );
}

function assertLimitAllowedByContract(parameters: unknown, limit: number): void {
  const schema = getQueryParameterSchema(parameters, "limit");
  const minimum = schema?.minimum;
  const maximum = schema?.maximum;
  if (
    schema?.type !== "integer" ||
    typeof minimum !== "number" ||
    typeof maximum !== "number" ||
    !Number.isInteger(limit) ||
    limit < minimum ||
    limit > maximum
  ) {
    throw new Error("Job-list limit must match the API contract bounds.");
  }
}

function getQueryParameterSchema(
  parameters: unknown,
  name: string
): Record<string, unknown> | undefined {
  if (!Array.isArray(parameters)) {
    return undefined;
  }
  const parameter = parameters.find(
    (candidate) =>
      isRecord(candidate) &&
      candidate.name === name &&
      candidate.in === "query" &&
      isRecord(candidate.schema)
  );
  return isRecord(parameter) && isRecord(parameter.schema)
    ? parameter.schema
    : undefined;
}

function hasCursorTokenParameter(parameters: unknown): boolean {
  const schema = getQueryParameterSchema(parameters, "cursor");
  return (
    schema?.["$ref"] === "#/components/schemas/JobListCursorToken" &&
    getComponentSchema("JobListCursorToken")?.pattern === JOB_LIST_CURSOR_PATTERN
  );
}

function getComponentSchema(name: string): Record<string, unknown> | undefined {
  const components = publicApiContract.components;
  if (!isRecord(components) || !isRecord(components.schemas)) {
    return undefined;
  }
  const schema = components.schemas[name];
  return isRecord(schema) ? schema : undefined;
}

function requiresNmrHttpSignatures(security: unknown): boolean {
  if (!Array.isArray(security)) {
    return false;
  }
  return security.some(
    (requirement) =>
      isRecord(requirement) &&
      Array.isArray(requirement.NmrSignature) &&
      Array.isArray(requirement.NmrSignatureInput)
  );
}
