import apiContract from "../../../api-contract/nmr_api_public.v1.json";

import {
  isJobListCursorToken,
  isPublicNonEmptyText,
  JOB_LIST_CURSOR_PATTERN
} from "./api-scalars";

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
const JOB_CREATE_PATH_TEMPLATE = "/v1/jobs";
const JOB_LIST_PATH_TEMPLATE = "/v1/jobs";
const JOB_READ_PATH_TEMPLATE = "/v1/jobs/{job_ref}";
const UNSAFE_PATH_SEGMENT_RE = /[/?#%\\\s]/;
const JOB_CREATE_REQUEST_SCHEMA = "JobCreateRequestV1";
const JOB_CREATE_RESPONSE_SCHEMA = "JobCreateResponseV1";
const JOB_LIST_RESPONSE_SCHEMA = "JobListResponseV1";
const JOB_SNAPSHOT_SCHEMA = "JobSnapshotV1";
const JOB_CREATE_REQUEST_KEYS = [
  "job_ref",
  "operation_ref",
  "project_ref",
  "analysis_kind_ref",
  "specification"
];
export const JOB_CREATE_RESPONSE_SCHEMA_ID = "nmr.job.create.response.v1";
export const JOB_CREATE_RESPONSE_KEYS = [
  "schema_id",
  "actor_ref",
  "analysis_kind_ref",
  "created_at",
  "job_ref",
  "operation_ref",
  "project_ref",
  "replayed",
  "request_fingerprint",
  "specification_fingerprint"
] as const;
export const JOB_LIST_RESPONSE_SCHEMA_ID = "nmr.job.list.response.v1";
export const JOB_LIST_RESPONSE_KEYS = [
  "schema_id",
  "project_ref",
  "jobs",
  "next_cursor"
] as const;
export const JOB_SNAPSHOT_KEYS = [
  "actor_ref",
  "analysis_kind_ref",
  "created_at",
  "job_ref",
  "operation_ref",
  "project_ref",
  "request_fingerprint",
  "specification_fingerprint",
  "state"
] as const;
const CONTENT_DIGEST_PARAMETER_REF =
  "#/components/parameters/ContentDigestHeader";
declare const JSON_INTEGER: unique symbol;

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

export function getJobCreateOperation(): ApiOperation {
  getJobCreateContractOperation();
  return {
    method: "POST",
    pathTemplate: JOB_CREATE_PATH_TEMPLATE
  };
}

function getJobCreateContractOperation(): PublicApiOperation {
  const pathItem = publicApiContract.paths[JOB_CREATE_PATH_TEMPLATE];
  if (!isRecord(pathItem)) {
    throw new Error("API contract does not expose the job-create route.");
  }
  const postOperation = pathItem.post;
  if (!isRecord(postOperation)) {
    throw new Error("API contract does not expose the job-create POST operation.");
  }
  const operation = postOperation as PublicApiOperation;
  if (
    !requiresNmrHttpSignatures(operation.security) ||
    !hasRequiredContentDigestHeader(operation.parameters) ||
    operation["x-nmr-requires-content-digest"] !== true ||
    operation["x-nmr-max-body-bytes"] !== 65536 ||
    operation["x-nmr-max-query-bytes"] !== 0
  ) {
    throw new Error(
      "API contract job-create operation must be signed, content-bearing, and budgeted."
    );
  }
  if (
    !hasJsonRequestBodySchema(operation, JOB_CREATE_REQUEST_SCHEMA) ||
    !hasJsonResponseSchema(operation, "200", JOB_CREATE_RESPONSE_SCHEMA) ||
    !hasJsonResponseSchema(operation, "201", JOB_CREATE_RESPONSE_SCHEMA)
  ) {
    throw new Error(
      "API contract job-create operation must use JSON request and response schemas."
    );
  }
  if (
    !hasClosedObjectSchema(JOB_CREATE_REQUEST_SCHEMA, JOB_CREATE_REQUEST_KEYS) ||
    !hasReviewedSchemaId(
      JOB_CREATE_RESPONSE_SCHEMA,
      JOB_CREATE_RESPONSE_SCHEMA_ID
    ) ||
    !hasClosedObjectSchema(JOB_CREATE_RESPONSE_SCHEMA, JOB_CREATE_RESPONSE_KEYS)
  ) {
    throw new Error(
      "API contract job-create schemas must keep the reviewed closed shapes."
    );
  }
  return operation;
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
  if (
    !hasJsonResponseSchema(operation, "200", JOB_LIST_RESPONSE_SCHEMA) ||
    !hasReviewedSchemaId(JOB_LIST_RESPONSE_SCHEMA, JOB_LIST_RESPONSE_SCHEMA_ID) ||
    !hasClosedObjectSchema(JOB_LIST_RESPONSE_SCHEMA, JOB_LIST_RESPONSE_KEYS) ||
    !hasJobListResponseJobsSchema() ||
    !hasClosedObjectSchema(JOB_SNAPSHOT_SCHEMA, JOB_SNAPSHOT_KEYS)
  ) {
    throw new Error(
      "API contract job-list response schemas must keep the reviewed closed shapes."
    );
  }
  return operation;
}

export function assertJobCreateResponseContract(): void {
  getJobCreateContractOperation();
}

export function assertJobListResponseContract(): void {
  getJobListContractOperation();
}

export function buildJobReadPath(jobRef: string): `/${string}` {
  if (jobRef === "" || UNSAFE_PATH_SEGMENT_RE.test(jobRef)) {
    throw new Error("Job reference is not safe for a route path segment.");
  }
  return JOB_READ_PATH_TEMPLATE.replace("{job_ref}", jobRef) as `/${string}`;
}

export type JsonInteger = number & {
  readonly [JSON_INTEGER]: "JsonInteger";
};

export type JsonIntegerTree =
  | null
  | boolean
  | JsonInteger
  | string
  | JsonIntegerTree[]
  | { [key: string]: JsonIntegerTree };

export type JobCreateRequestBody = {
  jobRef: string;
  operationRef: string;
  projectRef: string;
  analysisKindRef: string;
  specification: JsonIntegerTree;
};

export function buildJobCreatePath(): `/${string}` {
  getJobCreateContractOperation();
  return JOB_CREATE_PATH_TEMPLATE as `/${string}`;
}

export function jsonInteger(value: number): JsonInteger {
  if (!Number.isSafeInteger(value)) {
    throw new Error("JSON integer tree numbers must be safe integers.");
  }
  return value as JsonInteger;
}

export function buildJobCreateBody(body: JobCreateRequestBody): string {
  const operation = getJobCreateContractOperation();
  requirePublicNonEmptyText("job_ref", body.jobRef);
  requirePublicNonEmptyText("operation_ref", body.operationRef);
  requirePublicNonEmptyText("project_ref", body.projectRef);
  requirePublicNonEmptyText("analysis_kind_ref", body.analysisKindRef);
  if (!isJsonIntegerTree(body.specification)) {
    throw new Error("Job-create specification must be a JSON integer tree.");
  }
  const bodyText = JSON.stringify({
    job_ref: body.jobRef,
    operation_ref: body.operationRef,
    project_ref: body.projectRef,
    analysis_kind_ref: body.analysisKindRef,
    specification: body.specification
  });
  if (bodyText === undefined) {
    throw new Error("Job-create request body must be a JSON integer tree.");
  }
  const maxBodyBytes = operation["x-nmr-max-body-bytes"];
  if (!isPositiveInteger(maxBodyBytes)) {
    throw new Error("API contract job-create operation must have a body budget.");
  }
  if (byteLength(bodyText) > maxBodyBytes) {
    throw new Error("Job-create body exceeds the API contract body budget.");
  }
  return bodyText;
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
    if (!isJobListCursorToken(query.cursor)) {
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

export function encodeQueryComponent(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (character) =>
    `%${character.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

function byteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

function requirePublicNonEmptyText(name: string, value: unknown): asserts value is string {
  if (!isPublicNonEmptyText(value)) {
    throw new Error(`Job-create ${name} must be public non-empty text.`);
  }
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

function hasRequiredContentDigestHeader(parameters: unknown): boolean {
  if (!Array.isArray(parameters)) {
    return false;
  }
  const declaresHeader = parameters.some(
    (parameter) =>
      isRecord(parameter) && parameter.$ref === CONTENT_DIGEST_PARAMETER_REF
  );
  if (!declaresHeader) {
    return false;
  }
  const components = publicApiContract.components;
  if (!isRecord(components) || !isRecord(components.parameters)) {
    return false;
  }
  const parameter = components.parameters.ContentDigestHeader;
  return (
    isRecord(parameter) &&
    parameter.name === "Content-Digest" &&
    parameter.in === "header" &&
    parameter.required === true &&
    isRecord(parameter.schema) &&
    parameter.schema.type === "string"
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

function hasJsonRequestBodySchema(
  operation: Record<string, unknown>,
  schemaName: string
): boolean {
  const requestBody = operation.requestBody;
  if (!isRecord(requestBody) || requestBody.required !== true) {
    return false;
  }
  return getJsonContentSchemaRef(requestBody) === `#/components/schemas/${schemaName}`;
}

function hasJsonResponseSchema(
  operation: Record<string, unknown>,
  status: string,
  schemaName: string
): boolean {
  const responses = operation.responses;
  if (!isRecord(responses)) {
    return false;
  }
  const response = responses[status];
  return (
    isRecord(response) &&
    getJsonContentSchemaRef(response) === `#/components/schemas/${schemaName}`
  );
}

function getJsonContentSchemaRef(value: Record<string, unknown>): unknown {
  const content = value.content;
  if (!isRecord(content)) {
    return undefined;
  }
  const jsonContent = content["application/json"];
  if (!isRecord(jsonContent) || !isRecord(jsonContent.schema)) {
    return undefined;
  }
  return jsonContent.schema.$ref;
}

function hasClosedObjectSchema(
  name: string,
  requiredKeys: readonly string[]
): boolean {
  const schema = getComponentSchema(name);
  if (!schema || schema.type !== "object" || schema.additionalProperties !== false) {
    return false;
  }
  if (!hasSameStringSet(schema.required, requiredKeys) || !isRecord(schema.properties)) {
    return false;
  }
  return hasSameStringSet(Object.keys(schema.properties), requiredKeys);
}

function hasReviewedSchemaId(name: string, schemaId: string): boolean {
  const schema = getComponentSchema(name);
  const properties = schema?.properties;
  if (!schema || schema["x-nmr-schema-id"] !== schemaId || !isRecord(properties)) {
    return false;
  }
  const schemaIdProperty = properties.schema_id;
  return isRecord(schemaIdProperty) && schemaIdProperty.const === schemaId;
}

function hasJobListResponseJobsSchema(): boolean {
  const schema = getComponentSchema(JOB_LIST_RESPONSE_SCHEMA);
  const properties = schema?.properties;
  if (!schema || !isRecord(properties)) {
    return false;
  }
  const jobs = properties.jobs;
  return (
    isRecord(jobs) &&
    jobs.type === "array" &&
    isRecord(jobs.items) &&
    jobs.items.$ref === `#/components/schemas/${JOB_SNAPSHOT_SCHEMA}`
  );
}

function hasSameStringSet(value: unknown, expected: readonly string[]): boolean {
  return (
    Array.isArray(value) &&
    value.length === expected.length &&
    expected.every((item) => value.includes(item))
  );
}

function isJsonIntegerTree(value: unknown): value is JsonIntegerTree {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean"
  ) {
    return true;
  }
  if (typeof value === "number") {
    // Browser JSON numbers outside Number.isSafeInteger cannot be preserved as
    // exact integer values, so reject them before signing the request body.
    return Number.isSafeInteger(value);
  }
  if (Array.isArray(value)) {
    return isDenseArray(value) && value.every(isJsonIntegerTree);
  }
  if (!isPlainJsonObject(value)) {
    return false;
  }
  return Object.entries(value).every(
    ([key, entry]) => key !== "" && isJsonIntegerTree(entry)
  );
}

function isDenseArray(value: unknown[]): boolean {
  for (let index = 0; index < value.length; index += 1) {
    if (!Object.prototype.hasOwnProperty.call(value, index)) {
      return false;
    }
  }
  return true;
}

function isPlainJsonObject(
  value: unknown
): value is Record<string, JsonIntegerTree> {
  if (!isRecord(value) || Object.prototype.hasOwnProperty.call(value, "toJSON")) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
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
