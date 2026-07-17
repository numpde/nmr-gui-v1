import apiContract from "../../../api-contract/nmr_api_public.v1.json";

import {
  ANALYSIS_KIND_REF_MAX_LENGTH,
  ANALYSIS_KIND_REF_MIN_LENGTH,
  ANALYSIS_KIND_REF_PATTERN,
  isAnalysisKindRef,
  requireAnalysisKindRef,
  type AnalysisKindRef
} from "./analysis-kind-ref";
import {
  isPublicNonEmptyText
} from "./api-scalars";
import {
  isResourceRef,
  RESOURCE_REF_PATTERN,
  type ResourceRef
} from "./resource-ref";
import {
  ANALYSIS_KIND_LIST_CURSOR_PATTERN,
  ANALYSIS_RESULT_LIST_CURSOR_PATTERN,
  isAnalysisKindListCursorToken,
  isAnalysisResultListCursorToken,
  isJobListCursorToken,
  isProjectListCursorToken,
  JOB_LIST_CURSOR_PATTERN,
  PROJECT_LIST_CURSOR_PATTERN,
  type AnalysisKindListCursorToken,
  type AnalysisResultListCursorToken,
  type JobListCursorToken,
  type ProjectListCursorToken
} from "./list-cursor-token";
import {
  ANALYSIS_RESULT_REF_PATTERN,
  isAnalysisResultRef,
  type AnalysisResultRef
} from "./analysis-result-ref";
import {
  isJobRef,
  JOB_REF_MAX_LENGTH,
  JOB_REF_MIN_LENGTH,
  JOB_REF_PATTERN,
  JOB_REF_PATTERN_BODY,
  requireJobRef,
  type JobRef
} from "./job-ref";
import {
  PROVIDER_REF_MAX_LENGTH,
  PROVIDER_REF_MIN_LENGTH,
  PROVIDER_REF_PATTERN
} from "./provider-ref";
import {
  SHA256_FINGERPRINT_LENGTH,
  SHA256_FINGERPRINT_PATTERN
} from "./sha256-fingerprint";
import {
  jsonInteger,
  serializeJsonIntegerTreeInCanonicalOrder,
  serializeJsonIntegerTreeInPropertyOrder,
  type JsonIntegerTree
} from "./json-integer-tree";
import { hasExactKeys, isRecord } from "../protocol/object-shape";
import { CANONICAL_BASE64_PATTERN } from "../protocol/canonical-base64";
import {
  DuplicateJsonObjectNameError,
  parseJsonWithUniqueObjectNames
} from "../protocol/strict-json";
import { isWellFormedUnicode } from "../protocol/unicode";
import {
  PROBLEM_REQUEST_ID_MAX_LENGTH,
  PROBLEM_REQUEST_ID_MIN_LENGTH,
  PROBLEM_REQUEST_ID_PATTERN
} from "../problem/problem-request-id";
import {
  INPUT_PROBLEM_CODE_MAX_LENGTH,
  INPUT_PROBLEM_CODE_PATTERN,
  INPUT_PROBLEM_DETAIL_DISALLOWED_PATTERN,
  INPUT_PROBLEM_DETAIL_MAX_LENGTH,
  INPUT_PROBLEM_DETAIL_MAX_UTF8_BYTES,
  INPUT_PROBLEM_HTTP_STATUSES,
  PROBLEM_INSTANCE_MAX_LENGTH,
  PROBLEM_TITLE_MAX_LENGTH,
  PROBLEM_TITLE_MAX_UTF8_BYTES,
  PROBLEM_TYPE_MAX_LENGTH
} from "../problem/problem-response";

type PublicApiContract = {
  components?: unknown;
  paths: Record<string, unknown>;
  security?: unknown;
};

type PublicApiOperation = {
  security?: unknown;
  parameters?: unknown;
  responses?: unknown;
  requestBody?: unknown;
  "x-nmr-route-name"?: unknown;
  "x-nmr-action"?: unknown;
  "x-nmr-request-schema-id"?: unknown;
  "x-nmr-specification-schema-id"?: unknown;
  "x-nmr-response-schema-id"?: unknown;
  "x-nmr-requires-content-digest"?: unknown;
  "x-nmr-max-body-bytes"?: unknown;
  "x-nmr-max-specification-depth"?: unknown;
  "x-nmr-max-query-bytes"?: unknown;
  "x-nmr-max-response-bytes"?: unknown;
  "x-nmr-outcome-certainty"?: unknown;
};

const publicApiContract = apiContract as PublicApiContract;
const AUTHENTICATION_VERIFICATION_PATH_TEMPLATE =
  "/v1/authentication/verify";
const AUTHENTICATION_VERIFICATION_EXTENSIONS = new Set([
  "x-nmr-route-name",
  "x-nmr-requires-content-digest",
  "x-nmr-max-body-bytes",
  "x-nmr-max-query-bytes",
  "x-nmr-max-response-bytes"
]);
const JOB_CREATE_PATH_TEMPLATE = "/v1/jobs";
const JOB_LIST_PATH_TEMPLATE = "/v1/jobs";
const JOB_READ_PATH_TEMPLATE = "/v1/jobs/{job_ref}";
const JOB_CANCELLATION_PATH_TEMPLATE =
  "/v1/jobs/{job_ref}/cancellation";
const JOB_CANCELLATION_REJECTION_STATUSES = [400, 401, 403, 431] as const;
const PROJECT_LIST_PATH_TEMPLATE = "/v1/projects";
const ANALYSIS_KIND_LIST_PATH_TEMPLATE = "/v1/analysis-kinds";
const JOB_ANALYSIS_RESULT_LIST_PATH_TEMPLATE =
  "/v1/jobs/{job_ref}/analysis-results";
const JOB_ANALYSIS_RESULT_READ_PATH_TEMPLATE =
  "/v1/jobs/{job_ref}/analysis-results/{analysis_result_ref}";
const JOB_CREATE_REQUEST_SCHEMA = "JobCreateRequestV1";
const JOB_SPECIFICATION_SCHEMA = "JobSpecificationV1";
const JSON_INTEGER_TREE_SCHEMA = "JsonIntegerTreeV1";
const PROBLEM_DETAILS_SCHEMA = "ProblemDetailsV1";
const INPUT_PROBLEM_DETAILS_SCHEMA = "InputProblemDetailsV1";
const JOB_CREATE_RESPONSE_SCHEMA = "JobCreateResponseV1";
const JOB_LIST_RESPONSE_SCHEMA = "JobListResponseV1";
const JOB_READ_REQUEST_SCHEMA = "JobReadRequestV1";
const JOB_READ_RESPONSE_SCHEMA = "JobReadResponseV1";
const JOB_CANCELLATION_REQUEST_SCHEMA = "JobCancellationRequestV1";
const JOB_CANCELLATION_RESPONSE_SCHEMA = "JobCancellationResponseV1";
const JOB_SNAPSHOT_SCHEMA = "JobSnapshotV1";
const PROJECT_LIST_RESPONSE_SCHEMA = "ProjectListResponseV1";
const PROJECT_ITEM_SCHEMA = "ProjectItemV1";
const ANALYSIS_KIND_LIST_RESPONSE_SCHEMA = "AnalysisKindListResponseV1";
const ANALYSIS_KIND_ITEM_SCHEMA = "AnalysisKindItemV1";
const JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA =
  "JobAnalysisResultListResponseV1";
const JOB_ANALYSIS_RESULT_LIST_REQUEST_SCHEMA =
  "JobAnalysisResultListRequestV1";
const ANALYSIS_RESULT_LIST_ITEM_SCHEMA = "AnalysisResultListItemV1";
const JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA =
  "JobAnalysisResultReadResponseV1";
const JOB_ANALYSIS_RESULT_READ_REQUEST_SCHEMA =
  "JobAnalysisResultReadRequestV1";
const JOB_CREATE_REQUEST_KEYS = [
  "job_ref",
  "operation_ref",
  "project_ref",
  "analysis_kind_ref",
  "specification"
];
export const JOB_CREATE_RESPONSE_SCHEMA_ID = "nmr.job.create.response.v1";
export const JOB_CREATE_ACTION = "nmr.job.create";
export const JOB_CREATE_REQUEST_SCHEMA_ID = "nmr.job.create.request.v1";
export const JOB_SPECIFICATION_SCHEMA_ID = "nmr.job.specification.v1";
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
const JOB_LIST_PAGINATION = requireListPaginationContract(
  JOB_LIST_PATH_TEMPLATE,
  "job-list"
);
export const JOB_LIST_RESPONSE_SCHEMA_ID = "nmr.job.list.response.v1";
export const JOB_LIST_DEFAULT_LIMIT = JOB_LIST_PAGINATION.defaultLimit;
export const JOB_LIST_MAX_ITEMS = JOB_LIST_PAGINATION.maxItems;
export const JOB_LIST_RESPONSE_KEYS = [
  "schema_id",
  "project_ref",
  "jobs",
  "next_cursor"
] as const;
export const JOB_READ_RESPONSE_SCHEMA_ID = "nmr.job.read.response.v1";
export const JOB_READ_RESPONSE_KEYS = ["schema_id", "job"] as const;
const JOB_READ_REQUEST_SCHEMA_ID = "nmr.job.read.request.v1";
const JOB_READ_REQUEST_KEYS = ["job_ref"] as const;
export const JOB_CANCELLATION_ACTION = "nmr.job.cancel";
export const JOB_CANCELLATION_REQUEST_SCHEMA_ID =
  "nmr.job.cancellation.request.v1";
const JOB_CANCELLATION_REQUEST_KEYS = ["job_ref"] as const;
export const JOB_CANCELLATION_RESPONSE_SCHEMA_ID =
  "nmr.job.cancellation.response.v1";
export const JOB_CANCELLATION_RESPONSE_KEYS = [
  "schema_id",
  "actor_ref",
  "cancelled_at",
  "job_ref",
  "operation_ref",
  "replayed",
  "request_fingerprint",
  "state"
] as const;
export const JOB_CANCELLATION_OPERATION_REF_PATTERN =
  "^job_cancellation:sha256:[0-9a-f]{64}(?![\\s\\S])";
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
export const PROJECT_LIST_RESPONSE_SCHEMA_ID = "nmr.project.list.response.v1";
export const PROJECT_LIST_RESPONSE_KEYS = [
  "schema_id",
  "projects",
  "next_cursor"
] as const;
export const PROJECT_ITEM_KEYS = ["project_ref"] as const;
const PROJECT_LIST_PAGINATION = requireListPaginationContract(
  PROJECT_LIST_PATH_TEMPLATE,
  "project-list"
);
export const PROJECT_LIST_DEFAULT_LIMIT = PROJECT_LIST_PAGINATION.defaultLimit;
export const PROJECT_LIST_MAX_ITEMS = PROJECT_LIST_PAGINATION.maxItems;
export const ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID =
  "nmr.analysis_kind.list.response.v1";
export const ANALYSIS_KIND_LIST_RESPONSE_KEYS = [
  "schema_id",
  "project_ref",
  "analysis_kinds",
  "next_cursor"
] as const;
export const ANALYSIS_KIND_ITEM_KEYS = ["analysis_kind_ref", "name"] as const;
const ANALYSIS_KIND_LIST_PAGINATION = requireListPaginationContract(
  ANALYSIS_KIND_LIST_PATH_TEMPLATE,
  "analysis-kind-list"
);
export const ANALYSIS_KIND_LIST_DEFAULT_LIMIT =
  ANALYSIS_KIND_LIST_PAGINATION.defaultLimit;
export const ANALYSIS_KIND_LIST_MAX_ITEMS =
  ANALYSIS_KIND_LIST_PAGINATION.maxItems;
export const JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID =
  "nmr.job.analysis_result.list.response.v1";
export const JOB_ANALYSIS_RESULT_LIST_RESPONSE_KEYS = [
  "schema_id",
  "job_ref",
  "results",
  "next_cursor"
] as const;
export const ANALYSIS_RESULT_LIST_ITEM_KEYS = [
  "analysis_result_ref",
  "provider_ref",
  "result_schema_id",
  "result_fingerprint",
  "result_byte_length",
  "created_at"
] as const;
const JOB_ANALYSIS_RESULT_LIST_PAGINATION = requireListPaginationContract(
  JOB_ANALYSIS_RESULT_LIST_PATH_TEMPLATE,
  "job-analysis-result-list"
);
export const JOB_ANALYSIS_RESULT_LIST_MAX_ITEMS =
  JOB_ANALYSIS_RESULT_LIST_PAGINATION.maxItems;
export const JOB_ANALYSIS_RESULT_LIST_DEFAULT_LIMIT =
  JOB_ANALYSIS_RESULT_LIST_PAGINATION.defaultLimit;
export const JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA_ID =
  "nmr.job.analysis_result.read.response.v1";
export const JOB_ANALYSIS_RESULT_READ_RESPONSE_KEYS = [
  "schema_id",
  "job_ref",
  "analysis_result_ref",
  "result_schema_id",
  "result_fingerprint",
  "result_byte_length",
  "created_at",
  "canonical_result_base64"
] as const;
const CONTENT_DIGEST_PARAMETER_REF =
  "#/components/parameters/ContentDigestHeader";
type ApiOperation<Method extends "GET" | "POST" | "PUT"> = {
  method: Method;
  pathTemplate: string;
  maxResponseBytes: number;
};

type ProblemResponseContract = {
  cacheControl: "no-store";
  contentType: "application/problem+json";
};

export function getProblemResponseContract(): ProblemResponseContract {
  const schema = getComponentSchema(PROBLEM_DETAILS_SCHEMA);
  const inputSchema = getComponentSchema(INPUT_PROBLEM_DETAILS_SCHEMA);
  if (
    !hasProblemResponseComponent("ProblemResponse", PROBLEM_DETAILS_SCHEMA) ||
    !hasProblemResponseComponent(
      "InputProblemResponse",
      INPUT_PROBLEM_DETAILS_SCHEMA
    ) ||
    !hasClosedProblemSchema(schema, [
      "type",
      "title",
      "status",
      "instance",
      "request_id"
    ]) ||
    !hasClosedProblemSchema(inputSchema, [
      "type",
      "title",
      "status",
      "instance",
      "request_id",
      "code",
      "detail"
    ]) ||
    !hasProblemDetailsProperties(schema.properties, false) ||
    !hasProblemDetailsProperties(inputSchema.properties, true)
  ) {
    throw new Error(
      "API contract Problem responses must keep their reviewed status-partitioned shapes."
    );
  }
  return {
    cacheControl: "no-store",
    contentType: "application/problem+json"
  };
}

function hasProblemResponseComponent(
  responseName: string,
  schemaName: string
): boolean {
  const response = getComponentResponse(responseName);
  const headers = response?.headers;
  const cacheControl = isRecord(headers) ? headers["Cache-Control"] : undefined;
  const requestId = isRecord(headers) ? headers["X-Request-ID"] : undefined;
  return (
    response !== undefined &&
    hasExactKeys(response, ["content", "description", "headers"]) &&
    typeof response.description === "string" &&
    isRecord(headers) &&
    hasExactKeys(headers, ["Cache-Control", "X-Request-ID"]) &&
    isRecord(cacheControl) &&
    isRecord(cacheControl.schema) &&
    hasExactKeys(cacheControl.schema, ["const", "type"]) &&
    cacheControl.schema.type === "string" &&
    cacheControl.schema.const === "no-store" &&
    isRecord(requestId) &&
    isRecord(requestId.schema) &&
    hasExactKeys(requestId.schema, [
      "maxLength",
      "minLength",
      "pattern",
      "type"
    ]) &&
    requestId.schema.type === "string" &&
    requestId.schema.minLength === PROBLEM_REQUEST_ID_MIN_LENGTH &&
    requestId.schema.maxLength === PROBLEM_REQUEST_ID_MAX_LENGTH &&
    requestId.schema.pattern === PROBLEM_REQUEST_ID_PATTERN &&
    getProblemContentSchemaRef(response) ===
      `#/components/schemas/${schemaName}`
  );
}

function hasClosedProblemSchema(
  schema: Record<string, unknown> | undefined,
  keys: readonly string[]
): schema is Record<string, unknown> & { properties: Record<string, unknown> } {
  return (
    schema !== undefined &&
    hasExactKeys(schema, [
      "additionalProperties",
      "properties",
      "required",
      "type"
    ]) &&
    schema.type === "object" &&
    schema.additionalProperties === false &&
    hasSameStringSet(schema.required, keys) &&
    isRecord(schema.properties) &&
    hasSameStringSet(Object.keys(schema.properties), keys)
  );
}

export function getPublicDateTimePattern(): string {
  const schema = getComponentSchema("PublicDateTime");
  if (
    !schema ||
    !hasExactKeys(schema, ["format", "pattern", "type"]) ||
    schema.type !== "string" ||
    schema.format !== "date-time" ||
    typeof schema.pattern !== "string"
  ) {
    throw new Error(
      "API contract PublicDateTime must publish its canonical date-time pattern."
    );
  }
  return schema.pattern;
}

type AuthenticationVerificationOperation = {
  method: "GET";
  pathTemplate: typeof AUTHENTICATION_VERIFICATION_PATH_TEMPLATE;
  success: {
    kind: "no-content";
    httpStatus: 204;
    cacheControl: "no-store";
    maxResponseBytes: number;
  };
};

export function getAuthenticationVerificationOperation(): AuthenticationVerificationOperation {
  getProblemResponseContract();
  const pathItem = publicApiContract.paths[AUTHENTICATION_VERIFICATION_PATH_TEMPLATE];
  if (!isRecord(pathItem) || pathItem.parameters !== undefined) {
    throw new Error(
      "API contract authentication-verification path must not declare parameters."
    );
  }
  const operation = getContractGetOperation(
    AUTHENTICATION_VERIFICATION_PATH_TEMPLATE,
    "authentication-verification"
  );
  const maxResponseBytes = operation["x-nmr-max-response-bytes"];
  if (
    operation["x-nmr-route-name"] !== "authentication_verify" ||
    !operationRequiresNmrHttpSignatures(operation) ||
    operation["x-nmr-requires-content-digest"] !== false ||
    operation["x-nmr-max-body-bytes"] !== 0 ||
    operation["x-nmr-max-query-bytes"] !== 0 ||
    !isPositiveInteger(maxResponseBytes) ||
    operation.parameters !== undefined ||
    operation.requestBody !== undefined ||
    !hasAuthenticationVerificationResponses(operation) ||
    !hasOnlyAuthenticationVerificationExtensions(operation)
  ) {
    throw new Error(
      "API contract authentication-verification operation must remain an exact signed no-content boundary."
    );
  }
  return {
    method: "GET",
    pathTemplate: AUTHENTICATION_VERIFICATION_PATH_TEMPLATE,
    success: {
      kind: "no-content",
      httpStatus: 204,
      cacheControl: "no-store",
      maxResponseBytes
    }
  };
}

export function getJobListOperation(): ApiOperation<"GET"> {
  return jsonApiOperation(
    "GET",
    JOB_LIST_PATH_TEMPLATE,
    getJobListContractOperation()
  );
}

export function getJobReadOperation(): ApiOperation<"GET"> {
  return jsonApiOperation(
    "GET",
    JOB_READ_PATH_TEMPLATE,
    getJobReadContractOperation()
  );
}

export function getJobCancellationOperation(): ApiOperation<"PUT"> {
  return jsonApiOperation(
    "PUT",
    JOB_CANCELLATION_PATH_TEMPLATE,
    getJobCancellationContractOperation()
  );
}

export function getJobCreateOperation(): ApiOperation<"POST"> {
  return jsonApiOperation(
    "POST",
    JOB_CREATE_PATH_TEMPLATE,
    getJobCreateContractOperation()
  );
}

export function isDefinitiveJobCreateRejectionStatus(
  httpStatus: number
): boolean {
  const certainty = requireMutationOutcomeCertainty(
    getJobCreateContractOperation(),
    "Job-create"
  );
  return certainty.rejectedStatuses.includes(httpStatus);
}

export function isDefinitiveJobCancellationRejectionStatus(
  httpStatus: number
): httpStatus is (typeof JOB_CANCELLATION_REJECTION_STATUSES)[number] {
  const certainty = requireMutationOutcomeCertainty(
    getJobCancellationContractOperation(),
    "Job-cancellation",
    JOB_CANCELLATION_REJECTION_STATUSES
  );
  return certainty.rejectedStatuses.includes(httpStatus);
}

export function getProjectListOperation(): ApiOperation<"GET"> {
  return jsonApiOperation(
    "GET",
    PROJECT_LIST_PATH_TEMPLATE,
    getProjectListContractOperation()
  );
}

export function getAnalysisKindListOperation(): ApiOperation<"GET"> {
  return jsonApiOperation(
    "GET",
    ANALYSIS_KIND_LIST_PATH_TEMPLATE,
    getAnalysisKindListContractOperation()
  );
}

export function getJobAnalysisResultListOperation(): ApiOperation<"GET"> {
  return jsonApiOperation(
    "GET",
    JOB_ANALYSIS_RESULT_LIST_PATH_TEMPLATE,
    getJobAnalysisResultListContractOperation()
  );
}

export function getJobAnalysisResultReadOperation(): ApiOperation<"GET"> {
  return jsonApiOperation(
    "GET",
    JOB_ANALYSIS_RESULT_READ_PATH_TEMPLATE,
    getJobAnalysisResultReadContractOperation()
  );
}

function jsonApiOperation<Method extends "GET" | "POST" | "PUT">(
  method: Method,
  pathTemplate: string,
  operation: PublicApiOperation
): ApiOperation<Method> {
  const maxResponseBytes = operation["x-nmr-max-response-bytes"];
  if (!isPositiveInteger(maxResponseBytes)) {
    throw new Error(
      "API contract JSON operation must publish a positive response byte limit."
    );
  }
  return {
    method,
    pathTemplate,
    maxResponseBytes
  };
}

function getProjectListContractOperation(): PublicApiOperation {
  const operation = getContractGetOperation(
    PROJECT_LIST_PATH_TEMPLATE,
    "project-list"
  );
  assertDiscoveryGetOperation(operation, "project-list");
  if (
    !hasOptionalIntegerQueryParameter(
      operation.parameters,
      "limit",
      1,
      PROJECT_LIST_MAX_ITEMS,
      PROJECT_LIST_DEFAULT_LIMIT
    ) ||
    !hasOptionalQueryParameter(operation.parameters, "cursor") ||
    !hasCursorTokenParameter(
      operation.parameters,
      "ProjectListCursorToken",
      PROJECT_LIST_CURSOR_PATTERN
    ) ||
    !hasStandardJsonSuccessResponse(
      operation,
      "200",
      PROJECT_LIST_RESPONSE_SCHEMA
    ) ||
    !hasReviewedSchemaId(
      PROJECT_LIST_RESPONSE_SCHEMA,
      PROJECT_LIST_RESPONSE_SCHEMA_ID
    ) ||
    !hasClosedObjectSchema(
      PROJECT_LIST_RESPONSE_SCHEMA,
      PROJECT_LIST_RESPONSE_KEYS
    ) ||
    !hasArrayItemSchema(
      PROJECT_LIST_RESPONSE_SCHEMA,
      "projects",
      PROJECT_ITEM_SCHEMA,
      PROJECT_LIST_MAX_ITEMS
    ) ||
    !hasClosedObjectSchema(PROJECT_ITEM_SCHEMA, PROJECT_ITEM_KEYS) ||
    !hasPropertySchemaRef(PROJECT_ITEM_SCHEMA, "project_ref", "ResourceRef") ||
    !hasNullablePropertySchemaRef(
      PROJECT_LIST_RESPONSE_SCHEMA,
      "next_cursor",
      "ProjectListCursorToken"
    ) ||
    !hasResourceRefSchema()
  ) {
    throw new Error(
      "API contract project-list operation and schemas must keep the reviewed shapes."
    );
  }
  return operation;
}

function getAnalysisKindListContractOperation(): PublicApiOperation {
  const operation = getContractGetOperation(
    ANALYSIS_KIND_LIST_PATH_TEMPLATE,
    "analysis-kind-list"
  );
  assertDiscoveryGetOperation(operation, "analysis-kind-list");
  if (
    !hasRequiredQueryParameter(operation.parameters, "project_ref") ||
    !hasQueryParameterSchemaRef(
      operation.parameters,
      "project_ref",
      "ResourceRef"
    ) ||
    !hasOptionalIntegerQueryParameter(
      operation.parameters,
      "limit",
      1,
      ANALYSIS_KIND_LIST_MAX_ITEMS,
      ANALYSIS_KIND_LIST_DEFAULT_LIMIT
    ) ||
    !hasOptionalQueryParameter(operation.parameters, "cursor") ||
    !hasCursorTokenParameter(
      operation.parameters,
      "AnalysisKindListCursorToken",
      ANALYSIS_KIND_LIST_CURSOR_PATTERN
    ) ||
    !hasStandardJsonSuccessResponse(
      operation,
      "200",
      ANALYSIS_KIND_LIST_RESPONSE_SCHEMA
    ) ||
    !hasReviewedSchemaId(
      ANALYSIS_KIND_LIST_RESPONSE_SCHEMA,
      ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID
    ) ||
    !hasClosedObjectSchema(
      ANALYSIS_KIND_LIST_RESPONSE_SCHEMA,
      ANALYSIS_KIND_LIST_RESPONSE_KEYS
    ) ||
    !hasArrayItemSchema(
      ANALYSIS_KIND_LIST_RESPONSE_SCHEMA,
      "analysis_kinds",
      ANALYSIS_KIND_ITEM_SCHEMA,
      ANALYSIS_KIND_LIST_MAX_ITEMS
    ) ||
    !hasClosedObjectSchema(ANALYSIS_KIND_ITEM_SCHEMA, ANALYSIS_KIND_ITEM_KEYS) ||
    !hasPropertySchemaRef(
      ANALYSIS_KIND_LIST_RESPONSE_SCHEMA,
      "project_ref",
      "ResourceRef"
    ) ||
    !hasPropertySchemaRef(
      ANALYSIS_KIND_ITEM_SCHEMA,
      "analysis_kind_ref",
      "AnalysisKindRef"
    ) ||
    !hasPropertySchemaRef(ANALYSIS_KIND_ITEM_SCHEMA, "name", "NonEmptyText") ||
    !hasNullablePropertySchemaRef(
      ANALYSIS_KIND_LIST_RESPONSE_SCHEMA,
      "next_cursor",
      "AnalysisKindListCursorToken"
    ) ||
    !hasResourceRefSchema() ||
    !hasAnalysisKindRefSchema()
  ) {
    throw new Error(
      "API contract analysis-kind-list operation and schemas must keep the reviewed shapes."
    );
  }
  return operation;
}

function getJobAnalysisResultListContractOperation(): PublicApiOperation {
  const operation = getContractGetOperation(
    JOB_ANALYSIS_RESULT_LIST_PATH_TEMPLATE,
    "job-analysis-result-list"
  );
  assertDiscoveryGetOperation(operation, "job-analysis-result-list");
  if (
    !hasRequiredPathParameterSchemaRef(
      operation.parameters,
      "job_ref",
      "JobRef"
    ) ||
    !hasOptionalIntegerQueryParameter(
      operation.parameters,
      "limit",
      1,
      JOB_ANALYSIS_RESULT_LIST_MAX_ITEMS,
      JOB_ANALYSIS_RESULT_LIST_DEFAULT_LIMIT
    ) ||
    !hasIntegerPropertyBounds(
      JOB_ANALYSIS_RESULT_LIST_REQUEST_SCHEMA,
      "limit",
      1,
      JOB_ANALYSIS_RESULT_LIST_MAX_ITEMS,
      JOB_ANALYSIS_RESULT_LIST_DEFAULT_LIMIT
    ) ||
    !hasPropertySchemaRef(
      JOB_ANALYSIS_RESULT_LIST_REQUEST_SCHEMA,
      "job_ref",
      "JobRef"
    ) ||
    !hasOptionalQueryParameter(operation.parameters, "cursor") ||
    !hasCursorTokenParameter(
      operation.parameters,
      "AnalysisResultListCursorToken",
      ANALYSIS_RESULT_LIST_CURSOR_PATTERN
    ) ||
    !hasStandardJsonSuccessResponse(
      operation,
      "200",
      JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA
    ) ||
    !hasReviewedSchemaId(
      JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA,
      JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID
    ) ||
    !hasClosedObjectSchema(
      JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA,
      JOB_ANALYSIS_RESULT_LIST_RESPONSE_KEYS
    ) ||
    !hasPropertySchemaRef(
      JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA,
      "job_ref",
      "JobRef"
    ) ||
    !hasArrayItemSchema(
      JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA,
      "results",
      ANALYSIS_RESULT_LIST_ITEM_SCHEMA,
      JOB_ANALYSIS_RESULT_LIST_MAX_ITEMS
    ) ||
    !hasNullablePropertySchemaRef(
      JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA,
      "next_cursor",
      "AnalysisResultListCursorToken"
    ) ||
    !hasAnalysisResultItemSchema() ||
    !hasJobRefSchema() ||
    getComponentSchema("AnalysisResultRef")?.pattern !==
      ANALYSIS_RESULT_REF_PATTERN
  ) {
    throw new Error(
      "API contract job-analysis-result-list operation and schemas must keep the reviewed shapes."
    );
  }
  return operation;
}

function getJobAnalysisResultReadContractOperation(): PublicApiOperation {
  getProblemResponseContract();
  const operation = getContractGetOperation(
    JOB_ANALYSIS_RESULT_READ_PATH_TEMPLATE,
    "job-analysis-result-read"
  );
  if (
    !operationRequiresNmrHttpSignatures(operation) ||
    operation["x-nmr-requires-content-digest"] !== false ||
    operation["x-nmr-max-body-bytes"] !== 0 ||
    operation["x-nmr-max-query-bytes"] !== 0 ||
    !hasReviewedProblemResponseRefs(operation.responses) ||
    !hasRequiredPathParameterSchemaRef(
      operation.parameters,
      "job_ref",
      "JobRef"
    ) ||
    !hasRequiredPathParameterSchemaRef(
      operation.parameters,
      "analysis_result_ref",
      "AnalysisResultRef"
    ) ||
    !hasStandardJsonSuccessResponse(
      operation,
      "200",
      JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA
    ) ||
    !hasPropertySchemaRef(
      JOB_ANALYSIS_RESULT_READ_REQUEST_SCHEMA,
      "job_ref",
      "JobRef"
    ) ||
    !hasPropertySchemaRef(
      JOB_ANALYSIS_RESULT_READ_REQUEST_SCHEMA,
      "analysis_result_ref",
      "AnalysisResultRef"
    ) ||
    !hasReviewedSchemaId(
      JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA,
      JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA_ID
    ) ||
    !hasClosedObjectSchema(
      JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA,
      JOB_ANALYSIS_RESULT_READ_RESPONSE_KEYS
    ) ||
    !hasAnalysisResultReadResponseSchema() ||
    !hasJobRefSchema() ||
    getComponentSchema("AnalysisResultRef")?.pattern !==
      ANALYSIS_RESULT_REF_PATTERN
  ) {
    throw new Error(
      "API contract job-analysis-result-read operation and schema must keep the reviewed shape."
    );
  }
  return operation;
}

function getContractGetOperation(
  pathTemplate: string,
  operationName: string
): PublicApiOperation {
  const pathItem = publicApiContract.paths[pathTemplate];
  if (!isRecord(pathItem) || !isRecord(pathItem.get)) {
    throw new Error(
      `API contract does not expose the ${operationName} GET operation.`
    );
  }
  return pathItem.get as PublicApiOperation;
}

type ListPaginationContract = Readonly<{
  defaultLimit: number;
  maxItems: number;
}>;

function requireListPaginationContract(
  pathTemplate: string,
  operationName: string
): ListPaginationContract {
  const operation = getContractGetOperation(pathTemplate, operationName);
  const schema = getQueryParameterSchema(operation.parameters, "limit");
  const defaultLimit = schema?.default;
  const maxItems = schema?.maximum;
  if (
    !hasOptionalQueryParameter(operation.parameters, "limit") ||
    schema?.type !== "integer" ||
    schema.minimum !== 1 ||
    !isPositiveInteger(defaultLimit) ||
    !isPositiveInteger(maxItems) ||
    defaultLimit > maxItems
  ) {
    throw new Error(
      `API contract ${operationName} operation must publish valid pagination limits.`
    );
  }
  return { defaultLimit, maxItems };
}

function assertDiscoveryGetOperation(
  operation: PublicApiOperation,
  operationName: string
): void {
  getProblemResponseContract();
  if (
    !operationRequiresNmrHttpSignatures(operation) ||
    operation["x-nmr-requires-content-digest"] !== false ||
    operation["x-nmr-max-body-bytes"] !== 0 ||
    !isPositiveInteger(operation["x-nmr-max-query-bytes"]) ||
    !hasReviewedProblemResponseRefs(operation.responses)
  ) {
    throw new Error(
      `API contract ${operationName} operation must be signed, bodyless, and query-bounded.`
    );
  }
}

function getJobCreateContractOperation(): PublicApiOperation {
  getProblemResponseContract();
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
    !operationRequiresNmrHttpSignatures(operation) ||
    !hasRequiredContentDigestHeader(operation.parameters) ||
    operation["x-nmr-requires-content-digest"] !== true ||
    operation["x-nmr-max-body-bytes"] !== 65536 ||
    !isPositiveInteger(operation["x-nmr-max-specification-depth"]) ||
    operation["x-nmr-max-query-bytes"] !== 0 ||
    operation["x-nmr-action"] !== JOB_CREATE_ACTION ||
    operation["x-nmr-request-schema-id"] !== JOB_CREATE_REQUEST_SCHEMA_ID ||
    operation["x-nmr-specification-schema-id"] !==
      JOB_SPECIFICATION_SCHEMA_ID ||
    operation["x-nmr-response-schema-id"] !== JOB_CREATE_RESPONSE_SCHEMA_ID ||
    !hasReviewedProblemResponseRefs(operation.responses)
  ) {
    throw new Error(
      "API contract job-create operation must be signed, content-bearing, and budgeted."
    );
  }
  requireMutationOutcomeCertainty(operation, "Job-create");
  if (
    !hasJsonRequestBodySchema(operation, JOB_CREATE_REQUEST_SCHEMA) ||
    !hasStandardJsonSuccessResponse(
      operation,
      "200",
      JOB_CREATE_RESPONSE_SCHEMA
    ) ||
    !hasStandardJsonSuccessResponse(
      operation,
      "201",
      JOB_CREATE_RESPONSE_SCHEMA
    )
  ) {
    throw new Error(
      "API contract job-create operation must use reviewed request and response shapes."
    );
  }
  if (
    !hasClosedObjectSchema(JOB_CREATE_REQUEST_SCHEMA, JOB_CREATE_REQUEST_KEYS) ||
    !hasPropertySchemaRef(JOB_CREATE_REQUEST_SCHEMA, "job_ref", "JobRef") ||
    !hasPropertySchemaRef(
      JOB_CREATE_REQUEST_SCHEMA,
      "analysis_kind_ref",
      "AnalysisKindRef"
    ) ||
    !hasExactPropertySchemaRef(
      JOB_CREATE_REQUEST_SCHEMA,
      "specification",
      JOB_SPECIFICATION_SCHEMA
    ) ||
    !hasJobSpecificationSchema() ||
    !hasJsonIntegerTreeSchema() ||
    !hasReviewedSchemaId(
      JOB_CREATE_RESPONSE_SCHEMA,
      JOB_CREATE_RESPONSE_SCHEMA_ID
    ) ||
    !hasClosedObjectSchema(JOB_CREATE_RESPONSE_SCHEMA, JOB_CREATE_RESPONSE_KEYS) ||
    !hasPropertySchemaRef(JOB_CREATE_RESPONSE_SCHEMA, "job_ref", "JobRef") ||
    !hasPropertySchemaRef(
      JOB_CREATE_RESPONSE_SCHEMA,
      "analysis_kind_ref",
      "AnalysisKindRef"
    ) ||
    !hasPropertySchemaRef(
      JOB_CREATE_RESPONSE_SCHEMA,
      "request_fingerprint",
      "Fingerprint"
    ) ||
    !hasPropertySchemaRef(
      JOB_CREATE_RESPONSE_SCHEMA,
      "specification_fingerprint",
      "Fingerprint"
    ) ||
    !hasFingerprintSchema() ||
    !hasAnalysisKindRefSchema() ||
    !hasJobRefSchema()
  ) {
    throw new Error(
      "API contract job-create schemas must keep the reviewed closed shapes."
    );
  }
  return operation;
}

function getJobCancellationContractOperation(): PublicApiOperation {
  getProblemResponseContract();
  const pathItem = publicApiContract.paths[JOB_CANCELLATION_PATH_TEMPLATE];
  if (!isRecord(pathItem) || !isRecord(pathItem.put)) {
    throw new Error(
      "API contract does not expose the Job-cancellation PUT operation."
    );
  }
  const operation = pathItem.put as PublicApiOperation;
  requireMutationOutcomeCertainty(
    operation,
    "Job-cancellation",
    JOB_CANCELLATION_REJECTION_STATUSES
  );
  if (
    !operationRequiresNmrHttpSignatures(operation) ||
    operation["x-nmr-route-name"] !== "job_cancellation" ||
    operation["x-nmr-action"] !== JOB_CANCELLATION_ACTION ||
    operation["x-nmr-request-schema-id"] !==
      JOB_CANCELLATION_REQUEST_SCHEMA_ID ||
    operation["x-nmr-response-schema-id"] !==
      JOB_CANCELLATION_RESPONSE_SCHEMA_ID ||
    operation["x-nmr-requires-content-digest"] !== false ||
    operation["x-nmr-max-body-bytes"] !== 0 ||
    operation["x-nmr-max-query-bytes"] !== 0 ||
    operation.requestBody !== undefined ||
    !hasReviewedProblemResponseRefs(operation.responses) ||
    !Array.isArray(operation.parameters) ||
    operation.parameters.length !== 1 ||
    !hasRequiredPathParameterSchemaRef(
      operation.parameters,
      "job_ref",
      "JobRef"
    ) ||
    !hasJobCancellationResponses(operation) ||
    !hasDeclaredSchemaId(
      JOB_CANCELLATION_REQUEST_SCHEMA,
      JOB_CANCELLATION_REQUEST_SCHEMA_ID
    ) ||
    !hasClosedObjectSchema(
      JOB_CANCELLATION_REQUEST_SCHEMA,
      JOB_CANCELLATION_REQUEST_KEYS
    ) ||
    !hasPropertySchemaRef(
      JOB_CANCELLATION_REQUEST_SCHEMA,
      "job_ref",
      "JobRef"
    ) ||
    !hasReviewedSchemaId(
      JOB_CANCELLATION_RESPONSE_SCHEMA,
      JOB_CANCELLATION_RESPONSE_SCHEMA_ID
    ) ||
    !hasClosedObjectSchema(
      JOB_CANCELLATION_RESPONSE_SCHEMA,
      JOB_CANCELLATION_RESPONSE_KEYS
    ) ||
    !hasJobCancellationResponseSchema() ||
    !hasJobRefSchema()
  ) {
    throw new Error(
      "API contract Job-cancellation operation must remain an exact signed bodyless mutation."
    );
  }
  return operation;
}

type MutationOutcomeCertainty = Readonly<{
  rejectedStatuses: readonly number[];
}>;

function requireMutationOutcomeCertainty(
  operation: PublicApiOperation,
  operationName: string,
  expectedRejectedStatuses?: readonly number[]
): MutationOutcomeCertainty {
  const certainty = operation["x-nmr-outcome-certainty"];
  if (
    !isRecord(certainty) ||
    !hasExactKeys(certainty, [
      "committed-statuses",
      "otherwise",
      "rejected-statuses"
    ]) ||
    !hasExactNumberArray(certainty["committed-statuses"], [200, 201]) ||
    certainty.otherwise !== "unconfirmed" ||
    !isUniqueHttpStatusArray(certainty["rejected-statuses"]) ||
    certainty["rejected-statuses"].some(
      (status) => status === 200 || status === 201
    ) ||
    (expectedRejectedStatuses !== undefined &&
      !hasExactNumberArray(
        certainty["rejected-statuses"],
        expectedRejectedStatuses
      )) ||
    !hasResponseEntries(
      operation.responses,
      [...certainty["rejected-statuses"], "default"]
    )
  ) {
    throw new Error(
      `API contract ${operationName} operation must publish closed outcome certainty.`
    );
  }
  return { rejectedStatuses: certainty["rejected-statuses"] };
}

function hasResponseEntries(
  responses: unknown,
  statuses: readonly (number | string)[]
): boolean {
  return (
    isRecord(responses) &&
    statuses.every((status) =>
      Object.prototype.hasOwnProperty.call(responses, String(status))
    )
  );
}

function hasReviewedProblemResponseRefs(responses: unknown): boolean {
  if (!isRecord(responses)) return false;
  const problemResponses = Object.entries(responses).filter(
    ([status]) => !/^2[0-9]{2}$/.test(status)
  );
  return (
    problemResponses.length > 0 &&
    problemResponses.every(
      ([status, response]) =>
        isRecord(response) &&
        hasExactKeys(response, ["$ref"]) &&
        response.$ref === expectedProblemResponseRef(status)
    )
  );
}

function expectedProblemResponseRef(status: string): string | undefined {
  if (status === "default") {
    return "#/components/responses/ProblemResponse";
  }
  if (!/^[1-5][0-9]{2}$/.test(status)) {
    return undefined;
  }
  const numericStatus = Number(status);
  const inputProblem = INPUT_PROBLEM_HTTP_STATUSES.some(
    (candidate) => candidate === numericStatus
  );
  return inputProblem
    ? "#/components/responses/InputProblemResponse"
    : "#/components/responses/ProblemResponse";
}

function hasExactNumberArray(value: unknown, expected: readonly number[]): boolean {
  return (
    Array.isArray(value) &&
    value.length === expected.length &&
    value.every((item, index) => item === expected[index])
  );
}

function isUniqueHttpStatusArray(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every(
      (status) =>
        Number.isInteger(status) && status >= 400 && status <= 499
    ) &&
    new Set(value).size === value.length
  );
}

function getJobListContractOperation(): PublicApiOperation {
  getProblemResponseContract();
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
    !operationRequiresNmrHttpSignatures(operation) ||
    operation["x-nmr-requires-content-digest"] !== false ||
    operation["x-nmr-max-body-bytes"] !== 0 ||
    !isPositiveInteger(operation["x-nmr-max-query-bytes"]) ||
    !hasReviewedProblemResponseRefs(operation.responses)
  ) {
    throw new Error(
      "API contract job-list operation must be signed, bodyless, and query-bounded."
    );
  }
  if (
    !hasRequiredQueryParameter(operation.parameters, "project_ref") ||
    !hasQueryParameterSchemaRef(
      operation.parameters,
      "project_ref",
      "NonEmptyText"
    )
  ) {
    throw new Error(
      "API contract job-list operation must require project_ref in the query."
    );
  }
  if (
    !hasOptionalIntegerQueryParameter(
      operation.parameters,
      "limit",
      1,
      JOB_LIST_MAX_ITEMS,
      JOB_LIST_DEFAULT_LIMIT
    ) ||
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
    !hasStandardJsonSuccessResponse(
      operation,
      "200",
      JOB_LIST_RESPONSE_SCHEMA
    ) ||
    !hasReviewedSchemaId(JOB_LIST_RESPONSE_SCHEMA, JOB_LIST_RESPONSE_SCHEMA_ID) ||
    !hasClosedObjectSchema(JOB_LIST_RESPONSE_SCHEMA, JOB_LIST_RESPONSE_KEYS) ||
    !hasPropertySchemaRef(
      JOB_LIST_RESPONSE_SCHEMA,
      "project_ref",
      "NonEmptyText"
    ) ||
    !hasNullablePropertySchemaRef(
      JOB_LIST_RESPONSE_SCHEMA,
      "next_cursor",
      "JobListCursorToken"
    ) ||
    !hasJobListResponseJobsSchema() ||
    !hasJobSnapshotSchema()
  ) {
    throw new Error(
      "API contract job-list response schemas must keep the reviewed closed shapes."
    );
  }
  return operation;
}

function getJobReadContractOperation(): PublicApiOperation {
  getProblemResponseContract();
  const operation = getContractGetOperation(JOB_READ_PATH_TEMPLATE, "job-read");
  if (
    operation["x-nmr-route-name"] !== "job_read" ||
    operation["x-nmr-action"] !== "nmr.job.read" ||
    operation["x-nmr-request-schema-id"] !== JOB_READ_REQUEST_SCHEMA_ID ||
    operation["x-nmr-response-schema-id"] !== JOB_READ_RESPONSE_SCHEMA_ID ||
    !operationRequiresNmrHttpSignatures(operation) ||
    operation["x-nmr-requires-content-digest"] !== false ||
    operation["x-nmr-max-body-bytes"] !== 0 ||
    operation["x-nmr-max-query-bytes"] !== 0 ||
    !Array.isArray(operation.parameters) ||
    operation.parameters.length !== 1 ||
    !hasRequiredPathParameterSchemaRef(
      operation.parameters,
      "job_ref",
      "JobRef"
    ) ||
    !hasDeclaredSchemaId(JOB_READ_REQUEST_SCHEMA, JOB_READ_REQUEST_SCHEMA_ID) ||
    !hasClosedObjectSchema(JOB_READ_REQUEST_SCHEMA, JOB_READ_REQUEST_KEYS) ||
    !hasExactPropertySchemaRef(
      JOB_READ_REQUEST_SCHEMA,
      "job_ref",
      "JobRef"
    ) ||
    !hasReviewedProblemResponseRefs(operation.responses) ||
    !hasStandardJsonSuccessResponse(
      operation,
      "200",
      JOB_READ_RESPONSE_SCHEMA
    ) ||
    !hasReviewedSchemaId(
      JOB_READ_RESPONSE_SCHEMA,
      JOB_READ_RESPONSE_SCHEMA_ID
    ) ||
    !hasClosedObjectSchema(JOB_READ_RESPONSE_SCHEMA, JOB_READ_RESPONSE_KEYS) ||
    !hasExactPropertySchemaRef(
      JOB_READ_RESPONSE_SCHEMA,
      "job",
      JOB_SNAPSHOT_SCHEMA
    ) ||
    !hasJobSnapshotSchema()
  ) {
    throw new Error(
      "API contract job-read operation and schema must keep the reviewed shape."
    );
  }
  return operation;
}

export function buildJobCancellationPath(jobRef: JobRef): `/${string}` {
  getJobCancellationContractOperation();
  const validatedJobRef = requireJobRef("Job reference", jobRef);
  return JOB_CANCELLATION_PATH_TEMPLATE.replace(
    "{job_ref}",
    validatedJobRef
  ) as `/${string}`;
}

export type JobCancellationPath = { jobRef: JobRef };

export function parseJobCancellationRequestUrl(
  url: string
): JobCancellationPath {
  getJobCancellationContractOperation();
  const parsed = new URL(url);
  const jobRef = parseLiteralPathParameter(
    parsed.pathname,
    JOB_CANCELLATION_PATH_TEMPLATE,
    "{job_ref}",
    isJobRef
  );
  const canonicalPath =
    jobRef === undefined
      ? undefined
      : JOB_CANCELLATION_PATH_TEMPLATE.replace("{job_ref}", jobRef);
  if (
    parsed.search !== "" ||
    parsed.hash !== "" ||
    jobRef === undefined ||
    parsed.pathname !== canonicalPath
  ) {
    throw new Error(
      "Signed Job-cancellation request must target its exact contract route."
    );
  }
  return { jobRef };
}

export type JobReadPath = { jobRef: JobRef };

export function buildJobReadPath(input: JobReadPath): `/${string}` {
  getJobReadContractOperation();
  const jobRef = requireJobRef("Job reference", input.jobRef);
  return JOB_READ_PATH_TEMPLATE.replace(
    "{job_ref}",
    jobRef
  ) as `/${string}`;
}

export function parseJobReadRequestUrl(url: string): JobReadPath {
  getJobReadContractOperation();
  const parsed = new URL(url);
  const jobRef = parseLiteralPathParameter(
    parsed.pathname,
    JOB_READ_PATH_TEMPLATE,
    "{job_ref}",
    isJobRef
  );
  if (
    parsed.search !== "" ||
    parsed.hash !== "" ||
    jobRef === undefined ||
    parsed.pathname !== JOB_READ_PATH_TEMPLATE.replace("{job_ref}", jobRef)
  ) {
    throw new Error(
      "Signed Job-read request must contain valid literal Job path scope."
    );
  }
  return { jobRef };
}

export type JobCreateRequestBody = {
  jobRef: JobRef;
  operationRef: string;
  projectRef: string;
  analysisKindRef: AnalysisKindRef;
  specification: JsonIntegerTree;
};

export function buildJobCreatePath(): `/${string}` {
  getJobCreateContractOperation();
  return JOB_CREATE_PATH_TEMPLATE as `/${string}`;
}

export function getJobSpecificationMaxDepth(): number {
  const maximumDepth = getJobCreateContractOperation()[
    "x-nmr-max-specification-depth"
  ];
  if (!isPositiveInteger(maximumDepth)) {
    throw new Error(
      "API contract job-create operation must have a specification depth budget."
    );
  }
  return maximumDepth;
}

export function parseJobSpecificationJson(value: string): JsonIntegerTree {
  const maximumDepth = getJobSpecificationMaxDepth();
  assertJsonContainerDepth(value, maximumDepth);
  let parsed: unknown;
  try {
    parsed = parseJsonWithUniqueObjectNames(value);
  } catch (error) {
    if (error instanceof DuplicateJsonObjectNameError) {
      throw new Error(
        "Job-create specification must not contain duplicate object names."
      );
    }
    throw new Error("Job-create specification must be valid JSON.");
  }
  return normalizeJsonIntegerTree(parsed, maximumDepth);
}

export function buildJobCreateBody(body: JobCreateRequestBody): string {
  const operation = getJobCreateContractOperation();
  requireJobRef("Job-create job_ref", body.jobRef);
  requirePublicNonEmptyText("operation_ref", body.operationRef);
  requirePublicNonEmptyText("project_ref", body.projectRef);
  requireAnalysisKindRef("Job-create analysis_kind_ref", body.analysisKindRef);
  const specification = normalizeJsonIntegerTree(
    body.specification,
    getJobSpecificationMaxDepth()
  );
  const request: Record<string, JsonIntegerTree> = Object.create(null);
  request.job_ref = body.jobRef;
  request.operation_ref = body.operationRef;
  request.project_ref = body.projectRef;
  request.analysis_kind_ref = body.analysisKindRef;
  request.specification = specification;
  const bodyText = serializeJsonIntegerTreeInPropertyOrder(request);
  assertJobCreateBodyBudget(operation, bodyText);
  assertJobSpecificationEnvelopeBudget(specification);
  return bodyText;
}

export function parseJobCreateBody(bodyText: string): JobCreateRequestBody {
  const operation = getJobCreateContractOperation();
  assertJobCreateBodyBudget(operation, bodyText);
  const maximumDepth = getJobSpecificationMaxDepth();
  assertJsonContainerDepth(bodyText, maximumDepth + 1, maximumDepth);
  let value: unknown;
  try {
    value = parseJsonWithUniqueObjectNames(bodyText);
  } catch (error) {
    if (error instanceof DuplicateJsonObjectNameError) {
      throw new Error(
        "Signed Job-create request body must not contain duplicate object names."
      );
    }
    throw new Error("Signed Job-create request body must be valid JSON.");
  }
  if (
    !isRecord(value) ||
    !hasSameStringSet(Object.keys(value), JOB_CREATE_REQUEST_KEYS) ||
    !isJobRef(value.job_ref) ||
    !isPublicNonEmptyText(value.operation_ref) ||
    !isPublicNonEmptyText(value.project_ref) ||
    !isAnalysisKindRef(value.analysis_kind_ref)
  ) {
    throw new Error("Signed Job-create request body must match JobCreateRequestV1.");
  }
  const specification = normalizeJsonIntegerTree(
    value.specification,
    maximumDepth
  );
  assertJobSpecificationEnvelopeBudget(specification);
  return {
    jobRef: value.job_ref,
    operationRef: value.operation_ref,
    projectRef: value.project_ref,
    analysisKindRef: value.analysis_kind_ref,
    specification
  };
}

function assertJobCreateBodyBudget(
  operation: PublicApiOperation,
  bodyText: string
): void {
  const maxBodyBytes = operation["x-nmr-max-body-bytes"];
  if (!isPositiveInteger(maxBodyBytes)) {
    throw new Error("API contract job-create operation must have a body budget.");
  }
  if (byteLength(bodyText) > maxBodyBytes) {
    throw new Error("Job-create body exceeds the API contract body budget.");
  }
}

export function getJobSpecificationMaxCanonicalEnvelopeBytes(): number {
  const maximum = getComponentSchema(JOB_SPECIFICATION_SCHEMA)?.[
    "x-nmr-max-canonical-envelope-bytes"
  ];
  if (!isPositiveInteger(maximum)) {
    throw new Error(
      "API contract Job specification must publish a positive canonical envelope byte limit."
    );
  }
  return maximum;
}

function assertJobSpecificationEnvelopeBudget(
  specification: JsonIntegerTree
): void {
  const canonicalEnvelope: Record<string, JsonIntegerTree> = Object.create(null);
  canonicalEnvelope.schema_id = JOB_SPECIFICATION_SCHEMA_ID;
  canonicalEnvelope.specification = specification;
  const envelope = serializeJsonIntegerTreeInCanonicalOrder(canonicalEnvelope);
  if (byteLength(envelope) > getJobSpecificationMaxCanonicalEnvelopeBytes()) {
    throw new Error(
      "Job-create specification exceeds the API contract canonical envelope budget."
    );
  }
}

export type JobListQuery = {
  projectRef: string;
  limit?: number;
  cursor?: JobListCursorToken;
};

export function buildJobListPath(query: JobListQuery): `/${string}` {
  const operation = getJobListContractOperation();
  const projectRef = query.projectRef;
  if (!isPublicNonEmptyText(projectRef)) {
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

export function parseJobListRequestUrl(url: string): {
  projectRef: string;
  limit: number;
  cursor?: JobListCursorToken;
} {
  const parsed = parseListRequestUrl(
    url,
    {
      expectedPath: JOB_LIST_PATH_TEMPLATE,
      operation: getJobListContractOperation(),
      allowedNames: ["project_ref", "limit", "cursor"],
      defaultLimit: JOB_LIST_DEFAULT_LIMIT,
      maxItems: JOB_LIST_MAX_ITEMS,
      isCursor: isJobListCursorToken,
      label: "Job-list"
    }
  );
  const projectRefs = parsed.url.searchParams.getAll("project_ref");
  const projectRef = projectRefs[0];
  if (projectRefs.length !== 1 || !isPublicNonEmptyText(projectRef)) {
    throw new Error(
      "Signed Job-list request must contain one valid project_ref."
    );
  }
  return { projectRef, ...parsed.pagination };
}

export type ProjectListQuery = {
  limit?: number;
  cursor?: ProjectListCursorToken;
};

export function buildProjectListPath(query: ProjectListQuery = {}): `/${string}` {
  const operation = getProjectListContractOperation();
  return buildOptionalListQueryPath(
    PROJECT_LIST_PATH_TEMPLATE,
    operation,
    [],
    query,
    isProjectListCursorToken,
    "Project-list"
  );
}

export function parseProjectListRequestUrl(url: string): {
  limit: number;
  cursor?: ProjectListCursorToken;
} {
  return parseListRequestUrl(
    url,
    {
      expectedPath: PROJECT_LIST_PATH_TEMPLATE,
      operation: getProjectListContractOperation(),
      allowedNames: ["limit", "cursor"],
      defaultLimit: PROJECT_LIST_DEFAULT_LIMIT,
      maxItems: PROJECT_LIST_MAX_ITEMS,
      isCursor: isProjectListCursorToken,
      label: "Project-list"
    }
  ).pagination;
}

export type AnalysisKindListQuery = {
  projectRef: ResourceRef;
  limit?: number;
  cursor?: AnalysisKindListCursorToken;
};

export function buildAnalysisKindListPath(
  query: AnalysisKindListQuery
): `/${string}` {
  const operation = getAnalysisKindListContractOperation();
  if (!isResourceRef(query.projectRef)) {
    throw new Error(
      "Project reference is required for the analysis-kind-list query."
    );
  }
  return buildOptionalListQueryPath(
    ANALYSIS_KIND_LIST_PATH_TEMPLATE,
    operation,
    [`project_ref=${encodeQueryComponent(query.projectRef)}`],
    {
      ...(query.limit === undefined ? {} : { limit: query.limit }),
      ...(query.cursor === undefined ? {} : { cursor: query.cursor })
    },
    isAnalysisKindListCursorToken,
    "Analysis-kind-list"
  );
}

export function parseAnalysisKindListRequestUrl(url: string): {
  projectRef: ResourceRef;
  limit: number;
  cursor?: AnalysisKindListCursorToken;
} {
  const parsed = parseListRequestUrl(
    url,
    {
      expectedPath: ANALYSIS_KIND_LIST_PATH_TEMPLATE,
      operation: getAnalysisKindListContractOperation(),
      allowedNames: ["project_ref", "limit", "cursor"],
      defaultLimit: ANALYSIS_KIND_LIST_DEFAULT_LIMIT,
      maxItems: ANALYSIS_KIND_LIST_MAX_ITEMS,
      isCursor: isAnalysisKindListCursorToken,
      label: "Analysis-kind-list"
    }
  );
  const projectRefs = parsed.url.searchParams.getAll("project_ref");
  const projectRef = projectRefs[0];
  if (projectRefs.length !== 1 || !isResourceRef(projectRef)) {
    throw new Error(
      "Signed AnalysisKind-list request must contain one valid project_ref."
    );
  }
  return { projectRef, ...parsed.pagination };
}

export type JobAnalysisResultListQuery = {
  jobRef: JobRef;
  limit?: number;
  cursor?: AnalysisResultListCursorToken;
};

export function buildJobAnalysisResultListPath(
  query: JobAnalysisResultListQuery
): `/${string}` {
  const operation = getJobAnalysisResultListContractOperation();
  const jobRef = requireJobRef("Job reference", query.jobRef);
  const path = JOB_ANALYSIS_RESULT_LIST_PATH_TEMPLATE.replace(
    "{job_ref}",
    jobRef
  );
  return buildOptionalListQueryPath(
    path,
    operation,
    [],
    {
      ...(query.limit === undefined ? {} : { limit: query.limit }),
      ...(query.cursor === undefined ? {} : { cursor: query.cursor })
    },
    isAnalysisResultListCursorToken,
    "Job-analysis-result-list"
  );
}

export type ParsedJobAnalysisResultListRequest = Readonly<{
  jobRef: JobRef;
  limit: number;
  cursor?: AnalysisResultListCursorToken;
}>;

export function parseJobAnalysisResultListRequestUrl(
  url: string
): ParsedJobAnalysisResultListRequest {
  const operation = getJobAnalysisResultListContractOperation();
  const parsedUrl = new URL(url);
  const jobRef = parseLiteralPathParameter(
    parsedUrl.pathname,
    JOB_ANALYSIS_RESULT_LIST_PATH_TEMPLATE,
    "{job_ref}",
    isJobRef
  );
  if (jobRef === undefined) {
    throw new Error(
      "Signed Job-analysis-result-list request must contain one valid literal job_ref path scope."
    );
  }
  const parsed = parseListRequestUrl(
    url,
    {
      expectedPath: parsedUrl.pathname,
      operation,
      allowedNames: ["limit", "cursor"],
      defaultLimit: JOB_ANALYSIS_RESULT_LIST_DEFAULT_LIMIT,
      maxItems: JOB_ANALYSIS_RESULT_LIST_MAX_ITEMS,
      isCursor: isAnalysisResultListCursorToken,
      label: "Job-analysis-result-list"
    }
  );
  return { jobRef, ...parsed.pagination };
}

export type JobAnalysisResultReadPath = {
  jobRef: JobRef;
  analysisResultRef: AnalysisResultRef;
};

export function buildJobAnalysisResultReadPath(
  input: JobAnalysisResultReadPath
): `/${string}` {
  getJobAnalysisResultReadContractOperation();
  const jobRef = requireJobRef("Job reference", input.jobRef);
  if (!isAnalysisResultRef(input.analysisResultRef)) {
    throw new Error(
      "Analysis-result reference is required for the job-analysis-result-read path."
    );
  }
  return JOB_ANALYSIS_RESULT_READ_PATH_TEMPLATE.replace(
    "{job_ref}",
    jobRef
  ).replace("{analysis_result_ref}", input.analysisResultRef) as `/${string}`;
}

export function parseJobAnalysisResultReadRequestUrl(
  url: string
): JobAnalysisResultReadPath {
  getJobAnalysisResultReadContractOperation();
  const parsed = new URL(url);
  const resultMarker = "/{analysis_result_ref}";
  if (!JOB_ANALYSIS_RESULT_READ_PATH_TEMPLATE.endsWith(resultMarker)) {
    throw new Error(
      "API contract job-analysis-result-read path must end with its result parameter."
    );
  }
  const collectionTemplate = JOB_ANALYSIS_RESULT_READ_PATH_TEMPLATE.slice(
    0,
    -resultMarker.length
  );
  const resultSeparator = parsed.pathname.lastIndexOf("/");
  const collectionPath = parsed.pathname.slice(0, resultSeparator);
  const analysisResultRef = parsed.pathname.slice(resultSeparator + 1);
  const jobRef = parseLiteralPathParameter(
    collectionPath,
    collectionTemplate,
    "{job_ref}",
    isJobRef
  );
  if (
    parsed.search !== "" ||
    parsed.hash !== "" ||
    jobRef === undefined ||
    analysisResultRef.includes("%") ||
    !isAnalysisResultRef(analysisResultRef) ||
    parsed.pathname !== JOB_ANALYSIS_RESULT_READ_PATH_TEMPLATE
      .replace("{job_ref}", jobRef)
      .replace("{analysis_result_ref}", analysisResultRef)
  ) {
    throw new Error(
      "Signed Job-analysis-result-read request must contain valid literal result path scope."
    );
  }
  return { jobRef, analysisResultRef };
}

function parseLiteralPathParameter<Value extends string>(
  pathname: string,
  template: string,
  marker: string,
  accepts: (value: unknown) => value is Value
): Value | undefined {
  const markerIndex = template.indexOf(marker);
  if (markerIndex < 0 || template.indexOf(marker, markerIndex + 1) >= 0) {
    throw new Error("API contract path must contain its parameter exactly once.");
  }
  const prefix = template.slice(0, markerIndex);
  const suffix = template.slice(markerIndex + marker.length);
  if (!pathname.startsWith(prefix) || !pathname.endsWith(suffix)) {
    return undefined;
  }
  const value = pathname.slice(prefix.length, pathname.length - suffix.length);
  return value.includes("%") || !accepts(value) ? undefined : value;
}

function parseListRequestUrl<Cursor extends string>(
  url: string,
  options: {
    expectedPath: string;
    operation: PublicApiOperation;
    allowedNames: readonly string[];
    defaultLimit: number;
    maxItems: number;
    isCursor: (value: unknown) => value is Cursor;
    label: string;
  }
): { url: URL; pagination: { limit: number; cursor?: Cursor } } {
  const parsed = new URL(url);
  if (parsed.pathname !== options.expectedPath || parsed.hash !== "") {
    throw new Error(
      `Signed ${options.label} request must target its contract route.`
    );
  }
  for (const name of parsed.searchParams.keys()) {
    if (!options.allowedNames.includes(name)) {
      throw new Error(
        `Signed ${options.label} request contains an unsupported query field.`
      );
    }
  }
  const limits = parsed.searchParams.getAll("limit");
  const cursors = parsed.searchParams.getAll("cursor");
  if (limits.length > 1 || cursors.length > 1) {
    throw new Error(
      `Signed ${options.label} request must not duplicate query fields.`
    );
  }
  const limitText = limits[0];
  if (limitText !== undefined && !/^[1-9][0-9]*$/.test(limitText)) {
    throw new Error(`Signed ${options.label} request has an invalid limit.`);
  }
  const limit = limitText === undefined
    ? options.defaultLimit
    : Number(limitText);
  if (!Number.isInteger(limit) || limit > options.maxItems) {
    throw new Error(`Signed ${options.label} request has an invalid limit.`);
  }
  const cursor = cursors[0];
  if (cursor !== undefined && !options.isCursor(cursor)) {
    throw new Error(`Signed ${options.label} request has an invalid cursor.`);
  }
  const maxQueryBytes = options.operation["x-nmr-max-query-bytes"];
  if (
    !isPositiveInteger(maxQueryBytes) ||
    byteLength(parsed.search.slice(1)) > maxQueryBytes
  ) {
    throw new Error(
      `Signed ${options.label} query exceeds the API contract query budget.`
    );
  }
  return {
    url: parsed,
    pagination: { limit, ...(cursor === undefined ? {} : { cursor }) }
  };
}

function buildOptionalListQueryPath<Cursor extends string>(
  path: string,
  operation: PublicApiOperation,
  leadingQueryParts: string[],
  query: { limit?: number; cursor?: Cursor },
  isCursor: (value: unknown) => value is Cursor,
  label: string
): `/${string}` {
  const queryParts = [...leadingQueryParts];
  if (query.limit !== undefined) {
    assertLimitAllowedByContract(operation.parameters, query.limit, label);
    queryParts.push(`limit=${encodeQueryComponent(String(query.limit))}`);
  }
  if (query.cursor !== undefined) {
    if (!isCursor(query.cursor)) {
      throw new Error(`${label} cursor must be an unpadded base64url token.`);
    }
    queryParts.push(`cursor=${encodeQueryComponent(query.cursor)}`);
  }
  if (queryParts.length === 0) {
    return path as `/${string}`;
  }
  const queryString = queryParts.join("&");
  const maxQueryBytes = operation["x-nmr-max-query-bytes"];
  if (!isPositiveInteger(maxQueryBytes) || byteLength(queryString) > maxQueryBytes) {
    throw new Error(`${label} query exceeds the API contract query budget.`);
  }
  return `${path}?${queryString}` as `/${string}`;
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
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

function hasQueryParameterSchemaRef(
  parameters: unknown,
  name: string,
  schemaName: string
): boolean {
  return (
    getQueryParameterSchema(parameters, name)?.["$ref"] ===
    `#/components/schemas/${schemaName}`
  );
}

function hasRequiredPathParameterSchemaRef(
  parameters: unknown,
  name: string,
  schemaName: string
): boolean {
  if (!Array.isArray(parameters)) {
    return false;
  }
  return parameters.some(
    (parameter) =>
      isRecord(parameter) &&
      parameter.name === name &&
      parameter.in === "path" &&
      parameter.required === true &&
      isRecord(parameter.schema) &&
      parameter.schema.$ref === `#/components/schemas/${schemaName}`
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

function hasOptionalIntegerQueryParameter(
  parameters: unknown,
  name: string,
  minimum: number,
  maximum: number,
  defaultValue?: number
): boolean {
  const schema = getQueryParameterSchema(parameters, name);
  return (
    hasOptionalQueryParameter(parameters, name) &&
    schema?.type === "integer" &&
    schema.minimum === minimum &&
    schema.maximum === maximum &&
    (defaultValue === undefined || schema.default === defaultValue)
  );
}

function assertLimitAllowedByContract(
  parameters: unknown,
  limit: number,
  label = "Job-list"
): void {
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
    throw new Error(`${label} limit must match the API contract bounds.`);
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

function hasCursorTokenParameter(
  parameters: unknown,
  schemaName = "JobListCursorToken",
  pattern = JOB_LIST_CURSOR_PATTERN
): boolean {
  const schema = getQueryParameterSchema(parameters, "cursor");
  const component = getComponentSchema(schemaName);
  return (
    schema?.["$ref"] === `#/components/schemas/${schemaName}` &&
    component?.type === "string" &&
    component.pattern === pattern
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

function getPropertySchema(
  schemaName: string,
  propertyName: string
): Record<string, unknown> | undefined {
  const properties = getComponentSchema(schemaName)?.properties;
  const property = isRecord(properties) ? properties[propertyName] : undefined;
  return isRecord(property) ? property : undefined;
}

export function getAnalysisResultMaxBytes(): number {
  const listMaximum = getPropertySchema(
    ANALYSIS_RESULT_LIST_ITEM_SCHEMA,
    "result_byte_length"
  )?.maximum;
  const readMaximum = getPropertySchema(
    JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA,
    "result_byte_length"
  )?.maximum;
  if (
    !isPositiveInteger(listMaximum) ||
    listMaximum !== readMaximum
  ) {
    throw new Error(
      "API contract result schemas must publish one positive result byte limit."
    );
  }
  return listMaximum;
}

function getComponentResponse(name: string): Record<string, unknown> | undefined {
  const components = publicApiContract.components;
  if (!isRecord(components) || !isRecord(components.responses)) {
    return undefined;
  }
  const response = components.responses[name];
  return isRecord(response) ? response : undefined;
}

function getProblemContentSchemaRef(
  response: Record<string, unknown>
): unknown {
  const content = response.content;
  if (!isRecord(content) || !hasExactKeys(content, ["application/problem+json"])) {
    return undefined;
  }
  const representation = content["application/problem+json"];
  return isRecord(representation) &&
    hasExactKeys(representation, ["schema"]) &&
    isRecord(representation.schema) &&
    hasExactKeys(representation.schema, ["$ref"])
    ? representation.schema.$ref
    : undefined;
}

function hasProblemDetailsProperties(
  properties: Record<string, unknown>,
  inputProblem: boolean
): boolean {
  const instance = properties.instance;
  const title = properties.title;
  const type = properties.type;
  const requestId = properties.request_id;
  const status = properties.status;
  if (
    !hasBoundedStringSchema(instance, PROBLEM_INSTANCE_MAX_LENGTH) ||
    !hasBoundedStringSchema(type, PROBLEM_TYPE_MAX_LENGTH) ||
    !isRecord(title) ||
    !hasExactKeys(title, [
      "maxLength",
      "minLength",
      "type",
      "x-nmr-max-utf8-bytes"
    ]) ||
    title.type !== "string" ||
    title.minLength !== 1 ||
    title.maxLength !== PROBLEM_TITLE_MAX_LENGTH ||
    title["x-nmr-max-utf8-bytes"] !== PROBLEM_TITLE_MAX_UTF8_BYTES ||
    !isRecord(requestId) ||
    !hasExactKeys(requestId, [
      "maxLength",
      "minLength",
      "pattern",
      "type"
    ]) ||
    requestId.type !== "string" ||
    requestId.minLength !== PROBLEM_REQUEST_ID_MIN_LENGTH ||
    requestId.maxLength !== PROBLEM_REQUEST_ID_MAX_LENGTH ||
    requestId.pattern !== PROBLEM_REQUEST_ID_PATTERN ||
    !isRecord(status)
  ) {
    return false;
  }
  if (!inputProblem) {
    return (
      hasExactKeys(status, ["maximum", "minimum", "not", "type"]) &&
      status.type === "integer" &&
      status.minimum === 100 &&
      status.maximum === 599 &&
      isRecord(status.not) &&
      hasExactKeys(status.not, ["enum"]) &&
      hasExactNumberArray(status.not.enum, INPUT_PROBLEM_HTTP_STATUSES)
    );
  }
  const code = properties.code;
  const detail = properties.detail;
  return (
    hasExactKeys(status, ["enum", "type"]) &&
    status.type === "integer" &&
    hasExactNumberArray(status.enum, INPUT_PROBLEM_HTTP_STATUSES) &&
    isRecord(code) &&
    hasExactKeys(code, ["maxLength", "minLength", "pattern", "type"]) &&
    code.type === "string" &&
    code.minLength === 1 &&
    code.maxLength === INPUT_PROBLEM_CODE_MAX_LENGTH &&
    code.pattern === INPUT_PROBLEM_CODE_PATTERN &&
    isRecord(detail) &&
    hasExactKeys(detail, [
      "maxLength",
      "minLength",
      "not",
      "type",
      "x-nmr-max-utf8-bytes"
    ]) &&
    detail.type === "string" &&
    detail.minLength === 1 &&
    detail.maxLength === INPUT_PROBLEM_DETAIL_MAX_LENGTH &&
    detail["x-nmr-max-utf8-bytes"] ===
      INPUT_PROBLEM_DETAIL_MAX_UTF8_BYTES &&
    isRecord(detail.not) &&
    hasExactKeys(detail.not, ["pattern"]) &&
    detail.not.pattern === INPUT_PROBLEM_DETAIL_DISALLOWED_PATTERN
  );
}

function hasBoundedStringSchema(
  value: unknown,
  maximumLength: number
): boolean {
  return (
    isRecord(value) &&
    hasExactKeys(value, ["maxLength", "minLength", "type"]) &&
    value.type === "string" &&
    value.minLength === 1 &&
    value.maxLength === maximumLength
  );
}

function hasJsonIntegerTreeSchema(): boolean {
  const schema = getComponentSchema(JSON_INTEGER_TREE_SCHEMA);
  if (
    !schema ||
    !hasExactKeys(schema, ["description", "oneOf"]) ||
    typeof schema.description !== "string"
  ) {
    return false;
  }
  const oneOf = schema.oneOf;
  if (!Array.isArray(oneOf) || oneOf.length !== 6) return false;
  const recursiveRef = `#/components/schemas/${JSON_INTEGER_TREE_SCHEMA}`;
  return (
    ["null", "string", "boolean", "integer"].every((type) =>
      oneOf.some(
        (branch) =>
          isRecord(branch) &&
          hasExactKeys(branch, ["type"]) &&
          branch.type === type
      )
    ) &&
    oneOf.some(
      (branch) =>
        isRecord(branch) &&
        hasExactKeys(branch, ["items", "type"]) &&
        branch.type === "array" &&
        isRecord(branch.items) &&
        hasExactKeys(branch.items, ["$ref"]) &&
        branch.items.$ref === recursiveRef
    ) &&
    oneOf.some(
      (branch) =>
        isRecord(branch) &&
        hasExactKeys(branch, ["additionalProperties", "type"]) &&
        branch.type === "object" &&
        isRecord(branch.additionalProperties) &&
        hasExactKeys(branch.additionalProperties, ["$ref"]) &&
        branch.additionalProperties.$ref === recursiveRef
    )
  );
}

function hasExactPropertySchemaRef(
  schemaName: string,
  propertyName: string,
  referencedSchemaName: string
): boolean {
  const schema = getComponentSchema(schemaName);
  const properties = schema?.properties;
  const property = isRecord(properties) ? properties[propertyName] : undefined;
  return (
    isRecord(property) &&
    hasExactKeys(property, ["$ref"]) &&
    property.$ref === `#/components/schemas/${referencedSchemaName}`
  );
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

function hasStandardJsonSuccessResponse(
  operation: Record<string, unknown>,
  status: string,
  schemaName: string
): boolean {
  const responses = operation.responses;
  if (!isRecord(responses)) {
    return false;
  }
  const response = responses[status];
  const headers = isRecord(response) ? response.headers : undefined;
  const cacheControl = isRecord(headers) ? headers["Cache-Control"] : undefined;
  const cacheControlSchema = isRecord(cacheControl)
    ? cacheControl.schema
    : undefined;
  return (
    isRecord(response) &&
    isRecord(headers) &&
    hasExactKeys(headers, ["Cache-Control"]) &&
    isRecord(cacheControl) &&
    hasExactKeys(cacheControl, ["schema"]) &&
    isRecord(cacheControlSchema) &&
    hasExactKeys(cacheControlSchema, ["const", "type"]) &&
    cacheControlSchema.type === "string" &&
    cacheControlSchema.const === "no-store" &&
    hasExactJsonContentSchemaRef(response, schemaName)
  );
}

function hasExactJsonContentSchemaRef(
  value: Record<string, unknown>,
  schemaName: string
): boolean {
  const content = value.content;
  const jsonContent = isRecord(content) ? content["application/json"] : undefined;
  const schema = isRecord(jsonContent) ? jsonContent.schema : undefined;
  return (
    isRecord(content) &&
    hasExactKeys(content, ["application/json"]) &&
    isRecord(jsonContent) &&
    hasExactKeys(jsonContent, ["schema"]) &&
    isRecord(schema) &&
    hasExactKeys(schema, ["$ref"]) &&
    schema.$ref === `#/components/schemas/${schemaName}`
  );
}

function hasAuthenticationVerificationResponses(
  operation: PublicApiOperation
): boolean {
  const responses = operation.responses;
  if (
    !isRecord(responses) ||
    !hasOnlySuccessResponseStatuses(responses, ["204"]) ||
    !hasResponseEntries(responses, ["204", "401", "default"]) ||
    !hasReviewedProblemResponseRefs(responses)
  ) {
    return false;
  }
  const success = responses["204"];
  if (
    !isRecord(success) ||
    "content" in success ||
    !isRecord(success.headers)
  ) {
    return false;
  }
  const cacheControl = success.headers["Cache-Control"];
  if (
    !isRecord(cacheControl) ||
    !isRecord(cacheControl.schema) ||
    cacheControl.schema.const !== "no-store"
  ) {
    return false;
  }
  return true;
}

function hasJobCancellationResponses(
  operation: PublicApiOperation
): boolean {
  const responses = operation.responses;
  if (
    !isRecord(responses) ||
    !hasOnlySuccessResponseStatuses(responses, ["200", "201"])
  ) {
    return false;
  }
  return (
    hasJobCancellationSuccessResponse(responses["200"]) &&
    hasJobCancellationSuccessResponse(responses["201"])
  );
}

function hasOnlySuccessResponseStatuses(
  responses: Record<string, unknown>,
  expectedStatuses: readonly string[]
): boolean {
  const successStatuses = Object.keys(responses).filter((status) =>
    /^2[0-9]{2}$/.test(status)
  );
  return (
    successStatuses.length === expectedStatuses.length &&
    expectedStatuses.every((status) => successStatuses.includes(status))
  );
}

function hasJobCancellationSuccessResponse(response: unknown): boolean {
  if (!isRecord(response) || !isRecord(response.headers)) {
    return false;
  }
  const cacheControl = response.headers["Cache-Control"];
  const location = response.headers.Location;
  return (
    hasExactKeys(response.headers, ["Cache-Control", "Location"]) &&
    isRecord(cacheControl) &&
    isRecord(cacheControl.schema) &&
    cacheControl.schema.const === "no-store" &&
    isRecord(location) &&
    isRecord(location.schema) &&
    location.schema.pattern ===
      `^/v1/jobs/${JOB_REF_PATTERN_BODY}/cancellation(?![\\s\\S])` &&
    getJsonContentSchemaRef(response) ===
      `#/components/schemas/${JOB_CANCELLATION_RESPONSE_SCHEMA}`
  );
}

function hasJobCancellationResponseSchema(): boolean {
  const properties = getComponentSchema(
    JOB_CANCELLATION_RESPONSE_SCHEMA
  )?.properties;
  if (!isRecord(properties)) {
    return false;
  }
  const operationRef = properties.operation_ref;
  const replayed = properties.replayed;
  const state = properties.state;
  return (
    hasFingerprintSchema() &&
    hasPropertySchemaRef(
      JOB_CANCELLATION_RESPONSE_SCHEMA,
      "actor_ref",
      "NonEmptyText"
    ) &&
    hasPropertySchemaRef(
      JOB_CANCELLATION_RESPONSE_SCHEMA,
      "cancelled_at",
      "PublicDateTime"
    ) &&
    hasPropertySchemaRef(
      JOB_CANCELLATION_RESPONSE_SCHEMA,
      "job_ref",
      "JobRef"
    ) &&
    hasPropertySchemaRef(
      JOB_CANCELLATION_RESPONSE_SCHEMA,
      "request_fingerprint",
      "Fingerprint"
    ) &&
    isRecord(operationRef) &&
    operationRef.pattern === JOB_CANCELLATION_OPERATION_REF_PATTERN &&
    isRecord(replayed) &&
    replayed.type === "boolean" &&
    isRecord(state) &&
    state.const === "cancelled"
  );
}

function hasOnlyAuthenticationVerificationExtensions(
  operation: PublicApiOperation
): boolean {
  return Object.keys(operation)
    .filter((name) => name.startsWith("x-nmr-"))
    .every((name) => AUTHENTICATION_VERIFICATION_EXTENSIONS.has(name));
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

function hasDeclaredSchemaId(name: string, schemaId: string): boolean {
  return getComponentSchema(name)?.["x-nmr-schema-id"] === schemaId;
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

function hasJobSnapshotSchema(): boolean {
  const properties = getComponentSchema(JOB_SNAPSHOT_SCHEMA)?.properties;
  if (
    !hasClosedObjectSchema(JOB_SNAPSHOT_SCHEMA, JOB_SNAPSHOT_KEYS) ||
    !isRecord(properties)
  ) {
    return false;
  }
  const state = properties.state;
  return (
    hasAnalysisKindRefSchema() &&
    hasJobRefSchema() &&
    hasFingerprintSchema() &&
    hasPropertySchemaRef(JOB_SNAPSHOT_SCHEMA, "actor_ref", "NonEmptyText") &&
    hasPropertySchemaRef(
      JOB_SNAPSHOT_SCHEMA,
      "analysis_kind_ref",
      "AnalysisKindRef"
    ) &&
    hasPropertySchemaRef(JOB_SNAPSHOT_SCHEMA, "created_at", "PublicDateTime") &&
    hasPropertySchemaRef(JOB_SNAPSHOT_SCHEMA, "job_ref", "JobRef") &&
    hasPropertySchemaRef(JOB_SNAPSHOT_SCHEMA, "operation_ref", "NonEmptyText") &&
    hasPropertySchemaRef(JOB_SNAPSHOT_SCHEMA, "project_ref", "NonEmptyText") &&
    hasPropertySchemaRef(
      JOB_SNAPSHOT_SCHEMA,
      "request_fingerprint",
      "Fingerprint"
    ) &&
    hasPropertySchemaRef(
      JOB_SNAPSHOT_SCHEMA,
      "specification_fingerprint",
      "Fingerprint"
    ) &&
    isRecord(state) &&
    state.type === "string" &&
    hasSameStringSet(state.enum, ["submitted", "cancelled"])
  );
}

function hasJobRefSchema(): boolean {
  const schema = getComponentSchema("JobRef");
  return (
    schema?.type === "string" &&
    schema.minLength === JOB_REF_MIN_LENGTH &&
    schema.maxLength === JOB_REF_MAX_LENGTH &&
    schema.pattern === JOB_REF_PATTERN &&
    schema["x-nmr-runtime-validator"] === "require_job_ref"
  );
}

function hasResourceRefSchema(): boolean {
  const schema = getComponentSchema("ResourceRef");
  return (
    schema?.type === "string" &&
    schema.pattern === RESOURCE_REF_PATTERN &&
    schema["x-nmr-runtime-validator"] === "require_resource_ref"
  );
}

function hasProviderRefSchema(): boolean {
  const schema = getComponentSchema("ProviderRef");
  return (
    schema?.type === "string" &&
    schema.minLength === PROVIDER_REF_MIN_LENGTH &&
    schema.maxLength === PROVIDER_REF_MAX_LENGTH &&
    schema.pattern === PROVIDER_REF_PATTERN &&
    schema["x-nmr-runtime-validator"] === "require_provider_ref"
  );
}

function hasJobSpecificationSchema(): boolean {
  const schema = getComponentSchema(JOB_SPECIFICATION_SCHEMA);
  return (
    schema !== undefined &&
    hasExactKeys(schema, [
      "$ref",
      "description",
      "x-nmr-max-canonical-envelope-bytes",
      "x-nmr-schema-id"
    ]) &&
    schema.$ref === `#/components/schemas/${JSON_INTEGER_TREE_SCHEMA}` &&
    schema["x-nmr-schema-id"] === JOB_SPECIFICATION_SCHEMA_ID &&
    typeof schema.description === "string" &&
    schema.description.includes("canonical UTF-8 JSON envelope") &&
    isPositiveInteger(schema["x-nmr-max-canonical-envelope-bytes"])
  );
}

function hasAnalysisKindRefSchema(): boolean {
  const schema = getComponentSchema("AnalysisKindRef");
  return (
    schema?.type === "string" &&
    schema.minLength === ANALYSIS_KIND_REF_MIN_LENGTH &&
    schema.maxLength === ANALYSIS_KIND_REF_MAX_LENGTH &&
    schema.pattern === ANALYSIS_KIND_REF_PATTERN &&
    schema["x-nmr-runtime-validator"] === "require_analysis_kind_ref"
  );
}

function hasFingerprintSchema(): boolean {
  const schema = getComponentSchema("Fingerprint");
  return (
    schema?.type === "string" &&
    schema.minLength === SHA256_FINGERPRINT_LENGTH &&
    schema.maxLength === SHA256_FINGERPRINT_LENGTH &&
    schema.pattern === SHA256_FINGERPRINT_PATTERN &&
    schema["x-nmr-runtime-validator"] === "require_sha256_fingerprint"
  );
}

function hasArrayItemSchema(
  schemaName: string,
  propertyName: string,
  itemSchemaName: string,
  maxItems: number
): boolean {
  const value = getPropertySchema(schemaName, propertyName);
  return (
    value !== undefined &&
    value.type === "array" &&
    value.maxItems === maxItems &&
    isRecord(value.items) &&
    value.items.$ref === `#/components/schemas/${itemSchemaName}`
  );
}

function hasPropertySchemaRef(
  schemaName: string,
  propertyName: string,
  propertySchemaName: string
): boolean {
  const property = getPropertySchema(schemaName, propertyName);
  return (
    property !== undefined &&
    property.$ref === `#/components/schemas/${propertySchemaName}`
  );
}

function hasNullablePropertySchemaRef(
  schemaName: string,
  propertyName: string,
  propertySchemaName: string
): boolean {
  const property = getPropertySchema(schemaName, propertyName);
  if (property === undefined || !Array.isArray(property.oneOf)) {
    return false;
  }
  const expectedRef = `#/components/schemas/${propertySchemaName}`;
  return (
    property.oneOf.length === 2 &&
    property.oneOf.some(
      (candidate) => isRecord(candidate) && candidate.$ref === expectedRef
    ) &&
    property.oneOf.some(
      (candidate) => isRecord(candidate) && candidate.type === "null"
    )
  );
}

function hasAnalysisResultItemSchema(): boolean {
  return (
    hasFingerprintSchema() &&
    hasProviderRefSchema() &&
    hasClosedObjectSchema(
      ANALYSIS_RESULT_LIST_ITEM_SCHEMA,
      ANALYSIS_RESULT_LIST_ITEM_KEYS
    ) &&
    hasPropertySchemaRef(
      ANALYSIS_RESULT_LIST_ITEM_SCHEMA,
      "analysis_result_ref",
      "AnalysisResultRef"
    ) &&
    hasPropertySchemaRef(
      ANALYSIS_RESULT_LIST_ITEM_SCHEMA,
      "provider_ref",
      "ProviderRef"
    ) &&
    hasPropertySchemaRef(
      ANALYSIS_RESULT_LIST_ITEM_SCHEMA,
      "result_schema_id",
      "NonEmptyText"
    ) &&
    hasPropertySchemaRef(
      ANALYSIS_RESULT_LIST_ITEM_SCHEMA,
      "result_fingerprint",
      "Fingerprint"
    ) &&
    hasIntegerPropertyBounds(
      ANALYSIS_RESULT_LIST_ITEM_SCHEMA,
      "result_byte_length",
      1,
      getAnalysisResultMaxBytes()
    ) &&
    hasPropertySchemaRef(
      ANALYSIS_RESULT_LIST_ITEM_SCHEMA,
      "created_at",
      "PublicDateTime"
    )
  );
}

function hasAnalysisResultReadResponseSchema(): boolean {
  return (
    hasFingerprintSchema() &&
    hasPropertySchemaRef(
      JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA,
      "job_ref",
      "JobRef"
    ) &&
    hasPropertySchemaRef(
      JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA,
      "analysis_result_ref",
      "AnalysisResultRef"
    ) &&
    hasPropertySchemaRef(
      JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA,
      "result_schema_id",
      "NonEmptyText"
    ) &&
    hasPropertySchemaRef(
      JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA,
      "result_fingerprint",
      "Fingerprint"
    ) &&
    hasIntegerPropertyBounds(
      JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA,
      "result_byte_length",
      1,
      getAnalysisResultMaxBytes()
    ) &&
    hasPropertySchemaRef(
      JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA,
      "created_at",
      "PublicDateTime"
    ) &&
    hasCanonicalBase64Property(
      JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA,
      "canonical_result_base64"
    )
  );
}

function hasIntegerPropertyBounds(
  schemaName: string,
  propertyName: string,
  minimum: number,
  maximum?: number,
  defaultValue?: number
): boolean {
  const property = getPropertySchema(schemaName, propertyName);
  return (
    property !== undefined &&
    property.type === "integer" &&
    property.minimum === minimum &&
    (maximum === undefined || property.maximum === maximum) &&
    (defaultValue === undefined || property.default === defaultValue)
  );
}

function hasCanonicalBase64Property(
  schemaName: string,
  propertyName: string
): boolean {
  const property = getPropertySchema(schemaName, propertyName);
  return (
    property !== undefined &&
    property.type === "string" &&
    property.minLength === 1 &&
    property.maxLength === 1_048_576 &&
    property.pattern === CANONICAL_BASE64_PATTERN &&
    property.contentEncoding === "base64"
  );
}

function hasSameStringSet(value: unknown, expected: readonly string[]): boolean {
  return (
    Array.isArray(value) &&
    value.length === expected.length &&
    expected.every((item) => value.includes(item))
  );
}

function normalizeJsonIntegerTree(
  value: unknown,
  maximumDepth: number,
  depth = 0
): JsonIntegerTree {
  if (value === null || typeof value === "boolean") {
    return value;
  }
  if (typeof value === "string") {
    if (isWellFormedUnicode(value)) return value;
    throw new Error("Job-create specification strings must be valid Unicode.");
  }
  if (typeof value === "number") {
    // Browser JSON numbers outside Number.isSafeInteger cannot be preserved as
    // exact integer values, so reject them before signing.
    if (Number.isSafeInteger(value)) return jsonInteger(value);
    throw new Error("Job-create specification must be a JSON integer tree.");
  }
  if (Array.isArray(value)) {
    assertSpecificationContainerDepth(depth, maximumDepth);
    const items = jsonArrayDataItems(value);
    if (items === undefined) {
      throw new Error("Job-create specification must be a JSON integer tree.");
    }
    return items.map((item) =>
      normalizeJsonIntegerTree(item, maximumDepth, depth + 1)
    );
  }
  if (!isPlainJsonObject(value)) {
    throw new Error("Job-create specification must be a JSON integer tree.");
  }
  assertSpecificationContainerDepth(depth, maximumDepth);
  const normalized: Record<string, JsonIntegerTree> = Object.create(null);
  for (const [key, descriptor] of Object.entries(
    Object.getOwnPropertyDescriptors(value)
  )) {
    if (!descriptor.enumerable) continue;
    if (!isWellFormedUnicode(key)) {
      throw new Error("Job-create specification object names must be valid Unicode.");
    }
    if (!("value" in descriptor)) {
      throw new Error("Job-create specification must be a JSON integer tree.");
    }
    normalized[key] = normalizeJsonIntegerTree(
      descriptor.value,
      maximumDepth,
      depth + 1
    );
  }
  return normalized;
}

function assertJsonContainerDepth(
  value: string,
  maximumContainerDepth: number,
  specificationMaximumDepth = maximumContainerDepth
): void {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (const character of value) {
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (character === "\\") {
        escaped = true;
      } else if (character === '"') {
        inString = false;
      }
      continue;
    }
    if (character === '"') {
      inString = true;
    } else if (character === "[" || character === "{") {
      depth += 1;
      if (depth > maximumContainerDepth) {
        throw new Error(specificationDepthError(specificationMaximumDepth));
      }
    } else if (character === "]" || character === "}") {
      depth -= 1;
    }
  }
}

function assertSpecificationContainerDepth(
  depth: number,
  maximumDepth: number
): void {
  if (depth >= maximumDepth) {
    throw new Error(specificationDepthError(maximumDepth));
  }
}

function specificationDepthError(maximumDepth: number): string {
  return `Job-create specification exceeds the API contract nesting-depth limit of ${maximumDepth}.`;
}

function jsonArrayDataItems(value: unknown[]): unknown[] | undefined {
  const items: unknown[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
    if (descriptor === undefined || !("value" in descriptor)) return undefined;
    items.push(descriptor.value);
  }
  return items;
}

function isPlainJsonObject(
  value: unknown
): value is Record<string, JsonIntegerTree> {
  if (!isRecord(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function operationRequiresNmrHttpSignatures(
  operation: PublicApiOperation
): boolean {
  return requiresNmrHttpSignatures(
    operation.security === undefined
      ? publicApiContract.security
      : operation.security
  );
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
