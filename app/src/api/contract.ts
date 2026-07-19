import {
  isAnalysisKindRef,
  type AnalysisKindRef
} from "./analysis-kind-ref";
import {
  isProjectRef,
  type ProjectRef
} from "./project-ref";
import {
  isOperationRef,
  type OperationRef
} from "./operation-ref";
import {
  isAnalysisKindListCursorToken,
  isAnalysisResultListCursorToken,
  isJobListCursorToken,
  isProjectListCursorToken,
  type AnalysisKindListCursorToken,
  type AnalysisResultListCursorToken,
  type JobListCursorToken,
  type ProjectListCursorToken
} from "./list-cursor-token";
import {
  isAnalysisResultRef,
  type AnalysisResultRef
} from "./analysis-result-ref";
import {
  isJobRef,
  JOB_REF_PATTERN,
  requireJobRef,
  type JobRef
} from "./job-ref";
import {
  jobDescriptionErrorKind,
  isJobDescription,
  type JobDescription
} from "./job-description";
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
import { isWellFormedUnicode, utf8ByteLength } from "../protocol/unicode";
import { encodeQueryComponent } from "../protocol/query-component";
import {
  createProblemResponseContract,
  getProblemResponseContract,
  type ProblemResponseContract
} from "./problem-response";
import {
  PUBLIC_CONTRACT_SOURCE,
  requirePublicApiOperation,
  requireBoundedPublicStringExclusionContract,
  requirePublicComponentSchemaId,
  requirePublicOperationAction,
  readPublicStringSchemaContract,
  type PublicApiOperation,
  type PublicContractSource
} from "./public-contract-source";
import { RequestInputError } from "./request-input-error";
import { isStandardJsonSuccessResponse } from "./standard-json-response";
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
const JOB_DESCRIPTION_UPDATE_PATH_TEMPLATE = "/v1/jobs/{job_ref}";
const JOB_CANCELLATION_PATH_TEMPLATE =
  "/v1/jobs/{job_ref}/cancellation";
const PROJECT_LIST_PATH_TEMPLATE = "/v1/projects";
const ANALYSIS_KIND_LIST_PATH_TEMPLATE = "/v1/analysis-kinds";
const JOB_ANALYSIS_RESULT_LIST_PATH_TEMPLATE =
  "/v1/jobs/{job_ref}/analysis-results";
const JOB_ANALYSIS_RESULT_READ_PATH_TEMPLATE =
  "/v1/jobs/{job_ref}/analysis-results/{analysis_result_ref}";
const JOB_CREATE_REQUEST_SCHEMA = "JobCreateRequestV1";
const JOB_SPECIFICATION_SCHEMA = "JobSpecificationV1";
const JSON_INTEGER_TREE_SCHEMA = "JsonIntegerTreeV1";
const JOB_CREATE_RESPONSE_SCHEMA = "JobCreateResponseV1";
const JOB_LIST_RESPONSE_SCHEMA = "JobListResponseV1";
const JOB_READ_REQUEST_SCHEMA = "JobReadRequestV1";
const JOB_READ_RESPONSE_SCHEMA = "JobReadResponseV1";
const JOB_DESCRIPTION_UPDATE_REQUEST_SCHEMA =
  "JobDescriptionUpdateRequestV1";
const JOB_DESCRIPTION_UPDATE_RESPONSE_SCHEMA =
  "JobDescriptionUpdateResponseV1";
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
  "description",
  "specification"
];
export const JOB_CREATE_RESPONSE_SCHEMA_ID = requirePublicComponentSchemaId(
  JOB_CREATE_RESPONSE_SCHEMA
);
export const JOB_CREATE_ACTION = requirePublicOperationAction(
  JOB_CREATE_PATH_TEMPLATE,
  "post"
);
export const JOB_CREATE_REQUEST_SCHEMA_ID = requirePublicComponentSchemaId(
  JOB_CREATE_REQUEST_SCHEMA
);
export const JOB_SPECIFICATION_SCHEMA_ID = requirePublicComponentSchemaId(
  JOB_SPECIFICATION_SCHEMA
);
export const JOB_CREATE_RESPONSE_KEYS = Object.freeze([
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
] as const);
const JOB_LIST_PAGINATION = requireListPaginationContract(
  JOB_LIST_PATH_TEMPLATE,
  "job-list"
);
export const JOB_LIST_RESPONSE_SCHEMA_ID = requirePublicComponentSchemaId(
  JOB_LIST_RESPONSE_SCHEMA
);
export const JOB_LIST_DEFAULT_LIMIT = JOB_LIST_PAGINATION.defaultLimit;
export const JOB_LIST_MAX_ITEMS = JOB_LIST_PAGINATION.maxItems;
export const JOB_LIST_RESPONSE_KEYS = Object.freeze([
  "schema_id",
  "project_ref",
  "jobs",
  "next_cursor"
] as const);
export const JOB_READ_RESPONSE_SCHEMA_ID = requirePublicComponentSchemaId(
  JOB_READ_RESPONSE_SCHEMA
);
export const JOB_READ_RESPONSE_KEYS = Object.freeze(["schema_id", "job"] as const);
const JOB_READ_REQUEST_SCHEMA_ID = requirePublicComponentSchemaId(
  JOB_READ_REQUEST_SCHEMA
);
const JOB_READ_REQUEST_KEYS = ["job_ref"] as const;
const JOB_DESCRIPTION_UPDATE_REQUEST_KEYS = ["description"] as const;
export const JOB_DESCRIPTION_UPDATE_RESPONSE_KEYS = Object.freeze([
  "schema_id",
  "job"
] as const);
export const JOB_DESCRIPTION_UPDATE_ACTION = requirePublicOperationAction(
  JOB_DESCRIPTION_UPDATE_PATH_TEMPLATE,
  "patch"
);
export const JOB_DESCRIPTION_UPDATE_REQUEST_SCHEMA_ID =
  requirePublicComponentSchemaId(JOB_DESCRIPTION_UPDATE_REQUEST_SCHEMA);
export const JOB_DESCRIPTION_UPDATE_RESPONSE_SCHEMA_ID =
  requirePublicComponentSchemaId(JOB_DESCRIPTION_UPDATE_RESPONSE_SCHEMA);
export const JOB_CANCELLATION_ACTION = requirePublicOperationAction(
  JOB_CANCELLATION_PATH_TEMPLATE,
  "put"
);
export const JOB_CANCELLATION_REQUEST_SCHEMA_ID =
  requirePublicComponentSchemaId(JOB_CANCELLATION_REQUEST_SCHEMA);
const JOB_CANCELLATION_REQUEST_KEYS = ["job_ref"] as const;
export const JOB_CANCELLATION_RESPONSE_SCHEMA_ID =
  requirePublicComponentSchemaId(JOB_CANCELLATION_RESPONSE_SCHEMA);
export const JOB_CANCELLATION_RESPONSE_KEYS = Object.freeze([
  "schema_id",
  "actor_ref",
  "cancelled_at",
  "job_ref",
  "operation_ref",
  "replayed",
  "request_fingerprint",
  "state"
] as const);
export const JOB_SNAPSHOT_KEYS = Object.freeze([
  "actor_ref",
  "analysis_kind_ref",
  "created_at",
  "description",
  "job_ref",
  "operation_ref",
  "project_ref",
  "request_fingerprint",
  "specification_fingerprint",
  "state"
] as const);
export const PROJECT_LIST_RESPONSE_SCHEMA_ID = requirePublicComponentSchemaId(
  PROJECT_LIST_RESPONSE_SCHEMA
);
export const PROJECT_LIST_RESPONSE_KEYS = Object.freeze([
  "schema_id",
  "projects",
  "next_cursor"
] as const);
export const PROJECT_ITEM_KEYS = Object.freeze(["project_ref"] as const);
const PROJECT_LIST_PAGINATION = requireListPaginationContract(
  PROJECT_LIST_PATH_TEMPLATE,
  "project-list"
);
export const PROJECT_LIST_DEFAULT_LIMIT = PROJECT_LIST_PAGINATION.defaultLimit;
export const PROJECT_LIST_MAX_ITEMS = PROJECT_LIST_PAGINATION.maxItems;
export const ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID =
  requirePublicComponentSchemaId(ANALYSIS_KIND_LIST_RESPONSE_SCHEMA);
export const ANALYSIS_KIND_LIST_RESPONSE_KEYS = Object.freeze([
  "schema_id",
  "project_ref",
  "analysis_kinds",
  "next_cursor"
] as const);
export const ANALYSIS_KIND_ITEM_KEYS = Object.freeze([
  "analysis_kind_ref",
  "name"
] as const);
const ANALYSIS_KIND_LIST_PAGINATION = requireListPaginationContract(
  ANALYSIS_KIND_LIST_PATH_TEMPLATE,
  "analysis-kind-list"
);
export const ANALYSIS_KIND_LIST_DEFAULT_LIMIT =
  ANALYSIS_KIND_LIST_PAGINATION.defaultLimit;
export const ANALYSIS_KIND_LIST_MAX_ITEMS =
  ANALYSIS_KIND_LIST_PAGINATION.maxItems;
export const JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID =
  requirePublicComponentSchemaId(JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA);
export const JOB_ANALYSIS_RESULT_LIST_RESPONSE_KEYS = Object.freeze([
  "schema_id",
  "job_ref",
  "results",
  "next_cursor"
] as const);
export const ANALYSIS_RESULT_LIST_ITEM_KEYS = Object.freeze([
  "analysis_result_ref",
  "provider_ref",
  "result_schema_id",
  "result_fingerprint",
  "result_byte_length",
  "created_at"
] as const);
const JOB_ANALYSIS_RESULT_LIST_PAGINATION = requireListPaginationContract(
  JOB_ANALYSIS_RESULT_LIST_PATH_TEMPLATE,
  "job-analysis-result-list"
);
export const JOB_ANALYSIS_RESULT_LIST_MAX_ITEMS =
  JOB_ANALYSIS_RESULT_LIST_PAGINATION.maxItems;
export const JOB_ANALYSIS_RESULT_LIST_DEFAULT_LIMIT =
  JOB_ANALYSIS_RESULT_LIST_PAGINATION.defaultLimit;
export const JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA_ID =
  requirePublicComponentSchemaId(JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA);
export const JOB_ANALYSIS_RESULT_READ_RESPONSE_KEYS = Object.freeze([
  "schema_id",
  "job_ref",
  "analysis_result_ref",
  "result_schema_id",
  "result_fingerprint",
  "result_byte_length",
  "created_at",
  "canonical_result_base64"
] as const);
const CONTENT_DIGEST_PARAMETER_REF =
  "#/components/parameters/ContentDigestHeader";
type ApiOperation<Method extends "GET" | "PATCH" | "POST" | "PUT"> = Readonly<{
  method: Method;
  pathTemplate: string;
  maxResponseBytes: number;
}>;

type AuthenticationVerificationOperation = Readonly<{
  method: "GET";
  pathTemplate: typeof AUTHENTICATION_VERIFICATION_PATH_TEMPLATE;
  success: Readonly<{
    kind: "no-content";
    httpStatus: 204;
    cacheControl: "no-store";
    maxResponseBytes: number;
  }>;
}>;

export type JobCancellationContract = Readonly<{
  operation: ApiOperation<"PUT">;
  isDefinitiveRejectionStatus: (httpStatus: number) => boolean;
}>;

export function createAuthenticationVerificationOperation(
  source: PublicContractSource
): AuthenticationVerificationOperation {
  const pathItem = source.getPathItem(AUTHENTICATION_VERIFICATION_PATH_TEMPLATE);
  if (!isRecord(pathItem) || pathItem.parameters !== undefined) {
    throw new Error(
      "API contract authentication-verification path must not declare parameters."
    );
  }
  const operation = source.getOperation(
    AUTHENTICATION_VERIFICATION_PATH_TEMPLATE,
    "get"
  );
  if (operation === undefined) {
    throw new Error(
      "API contract authentication-verification operation must remain an exact signed no-content boundary."
    );
  }
  const maxResponseBytes = operation["x-nmr-max-response-bytes"];
  if (
    operation["x-nmr-route-name"] !== "authentication_verify" ||
    !operationRequiresNmrHttpSignatures(operation, source) ||
    operation["x-nmr-requires-content-digest"] !== false ||
    operation["x-nmr-max-body-bytes"] !== 0 ||
    operation["x-nmr-max-query-bytes"] !== 0 ||
    !isPositiveInteger(maxResponseBytes) ||
    operation.parameters !== undefined ||
    operation.requestBody !== undefined ||
    !hasAuthenticationVerificationResponses(
      operation,
      createProblemResponseContract(source)
    ) ||
    !hasOnlyAuthenticationVerificationExtensions(operation)
  ) {
    throw new Error(
      "API contract authentication-verification operation must remain an exact signed no-content boundary."
    );
  }
  return Object.freeze({
    method: "GET",
    pathTemplate: AUTHENTICATION_VERIFICATION_PATH_TEMPLATE,
    success: Object.freeze({
      kind: "no-content",
      httpStatus: 204,
      cacheControl: "no-store",
      maxResponseBytes
    })
  });
}

const AUTHENTICATION_VERIFICATION_OPERATION =
  createAuthenticationVerificationOperation(PUBLIC_CONTRACT_SOURCE);

export function getAuthenticationVerificationOperation(): AuthenticationVerificationOperation {
  return AUTHENTICATION_VERIFICATION_OPERATION;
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

export function getJobDescriptionUpdateOperation(): ApiOperation<"PATCH"> {
  return jsonApiOperation(
    "PATCH",
    JOB_DESCRIPTION_UPDATE_PATH_TEMPLATE,
    getJobDescriptionUpdateContractOperation()
  );
}

export function getJobCancellationOperation(): ApiOperation<"PUT"> {
  return JOB_CANCELLATION_CONTRACT.operation;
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
    "Job-create",
    [200, 201]
  );
  return certainty.rejectedStatuses.includes(httpStatus);
}

export function isDefinitiveJobCancellationRejectionStatus(
  httpStatus: number
): boolean {
  return JOB_CANCELLATION_CONTRACT.isDefinitiveRejectionStatus(httpStatus);
}

export function isDefinitiveJobDescriptionUpdateRejectionStatus(
  httpStatus: number
): boolean {
  const certainty = requireMutationOutcomeCertainty(
    getJobDescriptionUpdateContractOperation(),
    "Job-description update",
    [200]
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

function jsonApiOperation<Method extends "GET" | "PATCH" | "POST" | "PUT">(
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

function admitProjectListContractOperation(): PublicApiOperation {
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
    !hasCursorTokenQuerySchemaRef(
      operation.parameters,
      "ProjectListCursorToken"
    ) ||
    !hasStandardJsonSuccessResponse(
      operation,
      "200",
      PROJECT_LIST_RESPONSE_SCHEMA
    ) ||
    !hasSchemaIdConst(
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
    !hasPropertySchemaRef(PROJECT_ITEM_SCHEMA, "project_ref", "ProjectRef") ||
    !hasNullablePropertySchemaRef(
      PROJECT_LIST_RESPONSE_SCHEMA,
      "next_cursor",
      "ProjectListCursorToken"
    ) ||
    !hasProjectRefSchemaContract()
  ) {
    throw new Error(
      "API contract project-list operation and schemas must keep the reviewed shapes."
    );
  }
  return operation;
}

function admitAnalysisKindListContractOperation(): PublicApiOperation {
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
      "ProjectRef"
    ) ||
    !hasOptionalIntegerQueryParameter(
      operation.parameters,
      "limit",
      1,
      ANALYSIS_KIND_LIST_MAX_ITEMS,
      ANALYSIS_KIND_LIST_DEFAULT_LIMIT
    ) ||
    !hasOptionalQueryParameter(operation.parameters, "cursor") ||
    !hasCursorTokenQuerySchemaRef(
      operation.parameters,
      "AnalysisKindListCursorToken"
    ) ||
    !hasStandardJsonSuccessResponse(
      operation,
      "200",
      ANALYSIS_KIND_LIST_RESPONSE_SCHEMA
    ) ||
    !hasSchemaIdConst(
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
      "ProjectRef"
    ) ||
    !hasPropertySchemaRef(
      ANALYSIS_KIND_ITEM_SCHEMA,
      "analysis_kind_ref",
      "AnalysisKindRef"
    ) ||
    !hasPropertySchemaRef(
      ANALYSIS_KIND_ITEM_SCHEMA,
      "name",
      "AnalysisKindName"
    ) ||
    !hasNullablePropertySchemaRef(
      ANALYSIS_KIND_LIST_RESPONSE_SCHEMA,
      "next_cursor",
      "AnalysisKindListCursorToken"
    ) ||
    !hasProjectRefSchemaContract() ||
    !hasAnalysisKindRefSchemaContract() ||
    !hasAnalysisKindNameSchemaContract()
  ) {
    throw new Error(
      "API contract analysis-kind-list operation and schemas must keep the reviewed shapes."
    );
  }
  return operation;
}

function admitJobAnalysisResultListContractOperation(): PublicApiOperation {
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
    !hasCursorTokenQuerySchemaRef(
      operation.parameters,
      "AnalysisResultListCursorToken"
    ) ||
    !hasStandardJsonSuccessResponse(
      operation,
      "200",
      JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA
    ) ||
    !hasSchemaIdConst(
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
    !hasJobRefSchemaContract()
  ) {
    throw new Error(
      "API contract job-analysis-result-list operation and schemas must keep the reviewed shapes."
    );
  }
  return operation;
}

function admitJobAnalysisResultReadContractOperation(): PublicApiOperation {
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
    !hasSchemaIdConst(
      JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA,
      JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA_ID
    ) ||
    !hasClosedObjectSchema(
      JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA,
      JOB_ANALYSIS_RESULT_READ_RESPONSE_KEYS
    ) ||
    !hasAnalysisResultReadResponseSchema() ||
    !hasJobRefSchemaContract()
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
  try {
    return requirePublicApiOperation(pathTemplate, "get");
  } catch {
    throw new Error(
      `API contract does not expose the ${operationName} GET operation.`
    );
  }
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

function admitJobCreateContractOperation(): PublicApiOperation {
  const operation = requirePublicApiOperation(JOB_CREATE_PATH_TEMPLATE, "post");
  if (
    !operationRequiresNmrHttpSignatures(operation) ||
    !hasRequiredContentDigestHeader(operation.parameters) ||
    operation["x-nmr-requires-content-digest"] !== true ||
    !isPositiveInteger(operation["x-nmr-max-body-bytes"]) ||
    !isPositiveInteger(operation["x-nmr-max-specification-depth"]) ||
    operation["x-nmr-max-query-bytes"] !== 0 ||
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
  requireMutationOutcomeCertainty(operation, "Job-create", [200, 201]);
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
      "operation_ref",
      "OperationRef"
    ) ||
    !hasPropertySchemaRef(
      JOB_CREATE_REQUEST_SCHEMA,
      "project_ref",
      "ProjectRef"
    ) ||
    !hasPropertySchemaRef(
      JOB_CREATE_REQUEST_SCHEMA,
      "analysis_kind_ref",
      "AnalysisKindRef"
    ) ||
    !hasPropertySchemaRef(
      JOB_CREATE_REQUEST_SCHEMA,
      "description",
      "JobDescription"
    ) ||
    !hasExactPropertySchemaRef(
      JOB_CREATE_REQUEST_SCHEMA,
      "specification",
      JOB_SPECIFICATION_SCHEMA
    ) ||
    !hasJobSpecificationSchema() ||
    !hasJsonIntegerTreeSchema() ||
    !hasSchemaIdConst(
      JOB_CREATE_RESPONSE_SCHEMA,
      JOB_CREATE_RESPONSE_SCHEMA_ID
    ) ||
    !hasClosedObjectSchema(JOB_CREATE_RESPONSE_SCHEMA, JOB_CREATE_RESPONSE_KEYS) ||
    !hasPropertySchemaRef(JOB_CREATE_RESPONSE_SCHEMA, "job_ref", "JobRef") ||
    !hasPropertySchemaRef(
      JOB_CREATE_RESPONSE_SCHEMA,
      "operation_ref",
      "OperationRef"
    ) ||
    !hasPropertySchemaRef(
      JOB_CREATE_RESPONSE_SCHEMA,
      "project_ref",
      "ProjectRef"
    ) ||
    !hasPropertySchemaRef(
      JOB_CREATE_RESPONSE_SCHEMA,
      "actor_ref",
      "PrincipalRef"
    ) ||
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
    !hasFingerprintSchemaContract() ||
    !hasAnalysisKindRefSchemaContract() ||
    !hasJobRefSchemaContract() ||
    !hasOperationRefSchemaContract() ||
    !hasPrincipalRefSchemaContract() ||
    !hasProjectRefSchemaContract()
  ) {
    throw new Error(
      "API contract job-create schemas must keep the reviewed closed shapes."
    );
  }
  return operation;
}

export function createJobCancellationContract(
  source: PublicContractSource
): JobCancellationContract {
  const operation = source.getOperation(
    JOB_CANCELLATION_PATH_TEMPLATE,
    "put"
  );
  if (operation === undefined) {
    throw new Error(
      "API contract Job-cancellation operation must remain an exact signed bodyless mutation."
    );
  }
  const certainty = requireMutationOutcomeCertainty(
    operation,
    "Job-cancellation",
    [200, 201]
  );
  if (
    !operationRequiresNmrHttpSignatures(operation, source) ||
    operation["x-nmr-route-name"] !== "job_cancellation" ||
    operation["x-nmr-request-schema-id"] !==
      JOB_CANCELLATION_REQUEST_SCHEMA_ID ||
    operation["x-nmr-response-schema-id"] !==
      JOB_CANCELLATION_RESPONSE_SCHEMA_ID ||
    operation["x-nmr-requires-content-digest"] !== false ||
    operation["x-nmr-max-body-bytes"] !== 0 ||
    operation["x-nmr-max-query-bytes"] !== 0 ||
    operation.requestBody !== undefined ||
    !hasReviewedProblemResponseRefs(
      operation.responses,
      createProblemResponseContract(source)
    ) ||
    !Array.isArray(operation.parameters) ||
    operation.parameters.length !== 1 ||
    !hasRequiredPathParameterSchemaRef(
      operation.parameters,
      "job_ref",
      "JobRef"
    ) ||
    !hasJobCancellationResponses(operation) ||
    !hasClosedObjectSchema(
      JOB_CANCELLATION_REQUEST_SCHEMA,
      JOB_CANCELLATION_REQUEST_KEYS,
      source
    ) ||
    !hasPropertySchemaRef(
      JOB_CANCELLATION_REQUEST_SCHEMA,
      "job_ref",
      "JobRef",
      source
    ) ||
    !hasSchemaIdConst(
      JOB_CANCELLATION_RESPONSE_SCHEMA,
      JOB_CANCELLATION_RESPONSE_SCHEMA_ID,
      source
    ) ||
    !hasClosedObjectSchema(
      JOB_CANCELLATION_RESPONSE_SCHEMA,
      JOB_CANCELLATION_RESPONSE_KEYS,
      source
    ) ||
    !hasJobCancellationResponseSchema(source) ||
    !hasJobRefSchemaContract(source)
  ) {
    throw new Error(
      "API contract Job-cancellation operation must remain an exact signed bodyless mutation."
    );
  }
  const rejectedStatuses = Object.freeze([...certainty.rejectedStatuses]);
  return Object.freeze({
    operation: Object.freeze(
      jsonApiOperation("PUT", JOB_CANCELLATION_PATH_TEMPLATE, operation)
    ),
    isDefinitiveRejectionStatus: (httpStatus: number) =>
      rejectedStatuses.includes(httpStatus)
  });
}

const JOB_CANCELLATION_CONTRACT = createJobCancellationContract(
  PUBLIC_CONTRACT_SOURCE
);

function admitJobDescriptionUpdateContractOperation(): PublicApiOperation {
  const operation = requirePublicApiOperation(
    JOB_DESCRIPTION_UPDATE_PATH_TEMPLATE,
    "patch"
  );
  requireMutationOutcomeCertainty(operation, "Job-description update", [200]);
  if (
    !operationRequiresNmrHttpSignatures(operation) ||
    operation["x-nmr-route-name"] !== "job_description_update" ||
    operation["x-nmr-action"] !== JOB_DESCRIPTION_UPDATE_ACTION ||
    operation["x-nmr-request-schema-id"] !==
      JOB_DESCRIPTION_UPDATE_REQUEST_SCHEMA_ID ||
    operation["x-nmr-response-schema-id"] !==
      JOB_DESCRIPTION_UPDATE_RESPONSE_SCHEMA_ID ||
    operation["x-nmr-requires-content-digest"] !== true ||
    !isPositiveInteger(operation["x-nmr-max-body-bytes"]) ||
    operation["x-nmr-max-query-bytes"] !== 0 ||
    !hasRequiredContentDigestHeader(operation.parameters) ||
    !hasRequiredPathParameterSchemaRef(
      operation.parameters,
      "job_ref",
      "JobRef"
    ) ||
    !hasJsonRequestBodySchema(
      operation,
      JOB_DESCRIPTION_UPDATE_REQUEST_SCHEMA
    ) ||
    !hasStandardJsonSuccessResponse(
      operation,
      "200",
      JOB_DESCRIPTION_UPDATE_RESPONSE_SCHEMA
    ) ||
    !isRecord(operation.responses) ||
    !hasOnlySuccessResponseStatuses(operation.responses, ["200"]) ||
    !hasReviewedProblemResponseRefs(operation.responses) ||
    !hasClosedObjectSchema(
      JOB_DESCRIPTION_UPDATE_REQUEST_SCHEMA,
      JOB_DESCRIPTION_UPDATE_REQUEST_KEYS
    ) ||
    !hasPropertySchemaRef(
      JOB_DESCRIPTION_UPDATE_REQUEST_SCHEMA,
      "description",
      "JobDescription"
    ) ||
    !hasClosedObjectSchema(
      JOB_DESCRIPTION_UPDATE_RESPONSE_SCHEMA,
      JOB_DESCRIPTION_UPDATE_RESPONSE_KEYS
    ) ||
    !hasSchemaIdConst(
      JOB_DESCRIPTION_UPDATE_RESPONSE_SCHEMA,
      JOB_DESCRIPTION_UPDATE_RESPONSE_SCHEMA_ID
    ) ||
    !hasPropertySchemaRef(
      JOB_DESCRIPTION_UPDATE_RESPONSE_SCHEMA,
      "job",
      JOB_SNAPSHOT_SCHEMA
    ) ||
    !hasJobSnapshotSchema()
  ) {
    throw new Error(
      "API contract Job-description update must remain one exact signed PATCH."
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
  committedStatuses: readonly number[]
): MutationOutcomeCertainty {
  const certainty = operation["x-nmr-outcome-certainty"];
  if (
    !isRecord(certainty) ||
    !hasExactKeys(certainty, [
      "committed-statuses",
      "otherwise",
      "rejected-statuses"
    ]) ||
    !hasExactNumberArray(
      certainty["committed-statuses"],
      committedStatuses
    ) ||
    certainty.otherwise !== "unconfirmed" ||
    !isUniqueHttpStatusArray(certainty["rejected-statuses"]) ||
    certainty["rejected-statuses"].some(
      (status) => committedStatuses.includes(status)
    ) ||
    !hasResponseEntries(
      operation.responses,
      [...committedStatuses, ...certainty["rejected-statuses"], "default"]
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

function hasReviewedProblemResponseRefs(
  responses: unknown,
  problemContract: ProblemResponseContract = getProblemResponseContract()
): boolean {
  if (!isRecord(responses)) return false;
  const problemResponses = Object.entries(responses).filter(
    ([status]) => !/^2[0-9]{2}$/.test(status)
  );
  return (
    problemResponses.length > 0 &&
    problemResponses.every(
      ([status, response]) =>
        (status === "default" || /^[45][0-9]{2}$/.test(status)) &&
        isRecord(response) &&
        hasExactKeys(response, ["$ref"]) &&
        response.$ref === problemContract.expectedResponseRef(status)
    )
  );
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

function admitJobListContractOperation(): PublicApiOperation {
  const operation = getContractGetOperation(JOB_LIST_PATH_TEMPLATE, "job-list");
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
      "ProjectRef"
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
  if (!hasCursorTokenQuerySchemaRef(
    operation.parameters,
    "JobListCursorToken"
  )) {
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
    !hasSchemaIdConst(JOB_LIST_RESPONSE_SCHEMA, JOB_LIST_RESPONSE_SCHEMA_ID) ||
    !hasClosedObjectSchema(JOB_LIST_RESPONSE_SCHEMA, JOB_LIST_RESPONSE_KEYS) ||
    !hasPropertySchemaRef(
      JOB_LIST_RESPONSE_SCHEMA,
      "project_ref",
      "ProjectRef"
    ) ||
    !hasNullablePropertySchemaRef(
      JOB_LIST_RESPONSE_SCHEMA,
      "next_cursor",
      "JobListCursorToken"
    ) ||
    !hasJobListResponseJobsSchema() ||
    !hasJobSnapshotSchema() ||
    !hasProjectRefSchemaContract()
  ) {
    throw new Error(
      "API contract job-list response schemas must keep the reviewed closed shapes."
    );
  }
  return operation;
}

function admitJobReadContractOperation(): PublicApiOperation {
  const operation = getContractGetOperation(JOB_READ_PATH_TEMPLATE, "job-read");
  if (
    operation["x-nmr-route-name"] !== "job_read" ||
    typeof operation["x-nmr-action"] !== "string" ||
    operation["x-nmr-action"].length === 0 ||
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
    !hasSchemaIdConst(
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

function getProjectListContractOperation(): PublicApiOperation {
  return PROJECT_LIST_CONTRACT_OPERATION;
}

function getAnalysisKindListContractOperation(): PublicApiOperation {
  return ANALYSIS_KIND_LIST_CONTRACT_OPERATION;
}

function getJobAnalysisResultListContractOperation(): PublicApiOperation {
  return JOB_ANALYSIS_RESULT_LIST_CONTRACT_OPERATION;
}

function getJobAnalysisResultReadContractOperation(): PublicApiOperation {
  return JOB_ANALYSIS_RESULT_READ_CONTRACT_OPERATION;
}

function getJobCreateContractOperation(): PublicApiOperation {
  return JOB_CREATE_CONTRACT_OPERATION;
}

function getJobDescriptionUpdateContractOperation(): PublicApiOperation {
  return JOB_DESCRIPTION_UPDATE_CONTRACT_OPERATION;
}

function getJobListContractOperation(): PublicApiOperation {
  return JOB_LIST_CONTRACT_OPERATION;
}

function getJobReadContractOperation(): PublicApiOperation {
  return JOB_READ_CONTRACT_OPERATION;
}

export function buildJobCancellationPath(jobRef: JobRef): `/${string}` {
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

export type JobDescriptionUpdatePath = { jobRef: JobRef };

export type JobDescriptionUpdateRequestBody = {
  description: JobDescription;
};

export function buildJobDescriptionUpdatePath(
  path: JobDescriptionUpdatePath
): `/${string}` {
  getJobDescriptionUpdateContractOperation();
  const jobRef = requireJobRef("Job reference", path.jobRef);
  return JOB_DESCRIPTION_UPDATE_PATH_TEMPLATE.replace(
    "{job_ref}",
    jobRef
  ) as `/${string}`;
}

export function parseJobDescriptionUpdateRequestUrl(
  url: string
): JobDescriptionUpdatePath {
  getJobDescriptionUpdateContractOperation();
  const parsed = new URL(url);
  const jobRef = parseLiteralPathParameter(
    parsed.pathname,
    JOB_DESCRIPTION_UPDATE_PATH_TEMPLATE,
    "{job_ref}",
    isJobRef
  );
  if (
    parsed.search !== "" ||
    parsed.hash !== "" ||
    jobRef === undefined ||
    parsed.pathname !==
      JOB_DESCRIPTION_UPDATE_PATH_TEMPLATE.replace("{job_ref}", jobRef)
  ) {
    throw new Error(
      "Signed Job-description update must contain valid literal Job path scope."
    );
  }
  return { jobRef };
}

export function buildJobDescriptionUpdateBody(
  body: JobDescriptionUpdateRequestBody
): string {
  const operation = getJobDescriptionUpdateContractOperation();
  if (!isJobDescription(body.description)) {
    throw new RequestInputError({ code: "job-description-update-invalid" });
  }
  const request: Record<string, JsonIntegerTree> = Object.create(null);
  request.description = body.description;
  const bodyText = serializeJsonIntegerTreeInPropertyOrder(request);
  const maxBodyBytes = operation["x-nmr-max-body-bytes"];
  if (!isPositiveInteger(maxBodyBytes)) {
    throw new Error(
      "API contract Job-description update must publish a body budget."
    );
  }
  if (utf8ByteLength(bodyText) > maxBodyBytes) {
    throw new RequestInputError({ code: "job-description-update-body-too-large" });
  }
  return bodyText;
}

export function parseJobDescriptionUpdateBody(
  bodyText: string
): JobDescriptionUpdateRequestBody {
  const operation = getJobDescriptionUpdateContractOperation();
  const maxBodyBytes = operation["x-nmr-max-body-bytes"];
  if (
    !isPositiveInteger(maxBodyBytes) ||
    utf8ByteLength(bodyText) > maxBodyBytes
  ) {
    throw new Error(
      "Signed Job-description update body exceeds its contract budget."
    );
  }
  const value = parseJsonWithUniqueObjectNames(bodyText);
  if (
    !isRecord(value) ||
    !hasSameStringSet(
      Object.keys(value),
      JOB_DESCRIPTION_UPDATE_REQUEST_KEYS
    ) ||
    !isJobDescription(value.description)
  ) {
    throw new Error(
      "Signed Job-description update body must match JobDescriptionUpdateRequestV1."
    );
  }
  return { description: value.description };
}

export type JobCreateRequestBody = {
  jobRef: JobRef;
  operationRef: OperationRef;
  projectRef: ProjectRef;
  analysisKindRef: AnalysisKindRef;
  description: JobDescription;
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
      throw new RequestInputError({
        code: "job-create-specification-duplicate-names"
      });
    }
    if (error instanceof SyntaxError) {
      throw new RequestInputError({
        code: "job-create-specification-invalid-json"
      });
    }
    throw error;
  }
  return normalizeJsonIntegerTree(parsed, maximumDepth);
}

export function buildJobCreateBody(body: JobCreateRequestBody): string {
  const operation = getJobCreateContractOperation();
  if (!isJobRef(body.jobRef)) {
    throw new RequestInputError({ code: "job-create-job-ref-invalid" });
  }
  if (!isOperationRef(body.operationRef)) {
    throw new RequestInputError({
      code: "job-create-operation-ref-invalid"
    });
  }
  if (!isProjectRef(body.projectRef)) {
    throw new RequestInputError({ code: "job-create-project-ref-invalid" });
  }
  if (!isAnalysisKindRef(body.analysisKindRef)) {
    throw new RequestInputError({
      code: "job-create-analysis-kind-invalid"
    });
  }
  const descriptionError = jobDescriptionErrorKind(body.description);
  if (descriptionError !== null) {
    throw new RequestInputError({
      code: "job-create-description-invalid",
      reason: descriptionError
    });
  }
  const specification = normalizeJsonIntegerTree(
    body.specification,
    getJobSpecificationMaxDepth()
  );
  const request: Record<string, JsonIntegerTree> = Object.create(null);
  request.job_ref = body.jobRef;
  request.operation_ref = body.operationRef;
  request.project_ref = body.projectRef;
  request.analysis_kind_ref = body.analysisKindRef;
  request.description = body.description;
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
    if (error instanceof SyntaxError) {
      throw new Error("Signed Job-create request body must be valid JSON.");
    }
    throw error;
  }
  if (
    !isRecord(value) ||
    !hasSameStringSet(Object.keys(value), JOB_CREATE_REQUEST_KEYS) ||
    !isJobRef(value.job_ref) ||
    !isOperationRef(value.operation_ref) ||
    !isProjectRef(value.project_ref) ||
    !isAnalysisKindRef(value.analysis_kind_ref) ||
    !isJobDescription(value.description)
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
    description: value.description,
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
  if (utf8ByteLength(bodyText) > maxBodyBytes) {
    throw new RequestInputError({ code: "job-create-body-too-large" });
  }
}

export function getJobSpecificationMaxCanonicalEnvelopeBytes(): number {
  const maximum = PUBLIC_CONTRACT_SOURCE.getSchema(JOB_SPECIFICATION_SCHEMA)?.[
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
  if (
    utf8ByteLength(envelope) > getJobSpecificationMaxCanonicalEnvelopeBytes()
  ) {
    throw new RequestInputError({
      code: "job-create-specification-too-large"
    });
  }
}

export type JobListQuery = {
  projectRef: ProjectRef;
  limit?: number;
  cursor?: JobListCursorToken;
};

export function buildJobListPath(query: JobListQuery): `/${string}` {
  const operation = getJobListContractOperation();
  const projectRef = query.projectRef;
  if (!isProjectRef(projectRef)) {
    throw new RequestInputError({ code: "job-list-project-ref-missing" });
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
  if (utf8ByteLength(queryString) > maxQueryBytes) {
    throw new Error("Job-list query exceeds the API contract query budget.");
  }
  return `${JOB_LIST_PATH_TEMPLATE}?${queryString}` as `/${string}`;
}

export function parseJobListRequestUrl(url: string): {
  projectRef: ProjectRef;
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
  if (projectRefs.length !== 1 || !isProjectRef(projectRef)) {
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
  projectRef: ProjectRef;
  limit?: number;
  cursor?: AnalysisKindListCursorToken;
};

export function buildAnalysisKindListPath(
  query: AnalysisKindListQuery
): `/${string}` {
  const operation = getAnalysisKindListContractOperation();
  if (!isProjectRef(query.projectRef)) {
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
  projectRef: ProjectRef;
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
  if (projectRefs.length !== 1 || !isProjectRef(projectRef)) {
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
  const canonicalQueryParts: string[] = [];
  for (const name of options.allowedNames) {
    const values = parsed.searchParams.getAll(name);
    if (values.length > 1) {
      throw new Error(
        `Signed ${options.label} request must not duplicate query fields.`
      );
    }
    if (values[0] !== undefined) {
      canonicalQueryParts.push(
        `${encodeQueryComponent(name)}=${encodeQueryComponent(values[0])}`
      );
    }
  }
  const canonicalSearch = canonicalQueryParts.length === 0
    ? ""
    : `?${canonicalQueryParts.join("&")}`;
  if (parsed.search !== canonicalSearch) {
    throw new Error(
      `Signed ${options.label} request must use canonical query encoding and order.`
    );
  }
  const limits = parsed.searchParams.getAll("limit");
  const cursors = parsed.searchParams.getAll("cursor");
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
    utf8ByteLength(parsed.search.slice(1)) > maxQueryBytes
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
  if (
    !isPositiveInteger(maxQueryBytes) ||
    utf8ByteLength(queryString) > maxQueryBytes
  ) {
    throw new Error(`${label} query exceeds the API contract query budget.`);
  }
  return `${path}?${queryString}` as `/${string}`;
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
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

function hasCursorTokenQuerySchemaRef(
  parameters: unknown,
  schemaName: string
): boolean {
  const schema = getQueryParameterSchema(parameters, "cursor");
  return schema?.["$ref"] === `#/components/schemas/${schemaName}`;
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
  const parameter = PUBLIC_CONTRACT_SOURCE.getParameter("ContentDigestHeader");
  return (
    isRecord(parameter) &&
    parameter.name === "Content-Digest" &&
    parameter.in === "header" &&
    parameter.required === true &&
    isRecord(parameter.schema) &&
    parameter.schema.type === "string"
  );
}

function getPropertySchema(
  schemaName: string,
  propertyName: string
): Record<string, unknown> | undefined {
  const properties = PUBLIC_CONTRACT_SOURCE.getSchema(schemaName)?.properties;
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

function hasJsonIntegerTreeSchema(): boolean {
  const schema = PUBLIC_CONTRACT_SOURCE.getSchema(JSON_INTEGER_TREE_SCHEMA);
  if (
    !schema ||
    !hasOnlySchemaKeys(schema, ["oneOf"])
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
  const schema = PUBLIC_CONTRACT_SOURCE.getSchema(schemaName);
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
  return isStandardJsonSuccessResponse(responses[status], schemaName);
}

function hasAuthenticationVerificationResponses(
  operation: PublicApiOperation,
  problemContract: ProblemResponseContract
): boolean {
  const responses = operation.responses;
  if (
    !isRecord(responses) ||
    !hasOnlySuccessResponseStatuses(responses, ["204"]) ||
    !hasResponseEntries(responses, ["204", "401", "default"]) ||
    !hasReviewedProblemResponseRefs(responses, problemContract)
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
  const jobRefPatternBody = entireStringPatternBody(JOB_REF_PATTERN);
  return (
    hasExactKeys(response.headers, ["Cache-Control", "Location"]) &&
    isRecord(cacheControl) &&
    isRecord(cacheControl.schema) &&
    cacheControl.schema.const === "no-store" &&
    isRecord(location) &&
    isRecord(location.schema) &&
    jobRefPatternBody !== undefined &&
    location.schema.pattern ===
      `^/v1/jobs/${jobRefPatternBody}/cancellation(?![\\s\\S])` &&
    getJsonContentSchemaRef(response) ===
      `#/components/schemas/${JOB_CANCELLATION_RESPONSE_SCHEMA}`
  );
}

function entireStringPatternBody(pattern: string): string | undefined {
  const suffix = "(?![\\s\\S])";
  return pattern.startsWith("^") && pattern.endsWith(suffix)
    ? pattern.slice(1, -suffix.length)
    : undefined;
}

function hasJobCancellationResponseSchema(
  source: PublicContractSource = PUBLIC_CONTRACT_SOURCE
): boolean {
  const properties = source.getSchema(
    JOB_CANCELLATION_RESPONSE_SCHEMA
  )?.properties;
  if (!isRecord(properties)) {
    return false;
  }
  const replayed = properties.replayed;
  const state = properties.state;
  return (
    hasFingerprintSchemaContract(source) &&
    hasJobCancellationOperationRefSchemaContract(source) &&
    hasPrincipalRefSchemaContract(source) &&
    hasPropertySchemaRef(
      JOB_CANCELLATION_RESPONSE_SCHEMA,
      "actor_ref",
      "PrincipalRef",
      source
    ) &&
    hasPropertySchemaRef(
      JOB_CANCELLATION_RESPONSE_SCHEMA,
      "cancelled_at",
      "PublicDateTime",
      source
    ) &&
    hasPropertySchemaRef(
      JOB_CANCELLATION_RESPONSE_SCHEMA,
      "job_ref",
      "JobRef",
      source
    ) &&
    hasPropertySchemaRef(
      JOB_CANCELLATION_RESPONSE_SCHEMA,
      "operation_ref",
      "JobCancellationOperationRef",
      source
    ) &&
    hasPropertySchemaRef(
      JOB_CANCELLATION_RESPONSE_SCHEMA,
      "request_fingerprint",
      "Fingerprint",
      source
    ) &&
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
  requiredKeys: readonly string[],
  source: PublicContractSource = PUBLIC_CONTRACT_SOURCE
): boolean {
  const schema = source.getSchema(name);
  if (!schema || schema.type !== "object" || schema.additionalProperties !== false) {
    return false;
  }
  if (!hasSameStringSet(schema.required, requiredKeys) || !isRecord(schema.properties)) {
    return false;
  }
  return hasSameStringSet(Object.keys(schema.properties), requiredKeys);
}

function hasSchemaIdConst(
  name: string,
  schemaId: string,
  source: PublicContractSource = PUBLIC_CONTRACT_SOURCE
): boolean {
  const schema = source.getSchema(name);
  const properties = schema?.properties;
  if (!isRecord(properties)) {
    return false;
  }
  const schemaIdProperty = properties.schema_id;
  return isRecord(schemaIdProperty) && schemaIdProperty.const === schemaId;
}

function hasJobListResponseJobsSchema(): boolean {
  const schema = PUBLIC_CONTRACT_SOURCE.getSchema(JOB_LIST_RESPONSE_SCHEMA);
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
  const properties = PUBLIC_CONTRACT_SOURCE.getSchema(
    JOB_SNAPSHOT_SCHEMA
  )?.properties;
  if (
    !hasClosedObjectSchema(JOB_SNAPSHOT_SCHEMA, JOB_SNAPSHOT_KEYS) ||
    !isRecord(properties)
  ) {
    return false;
  }
  const state = properties.state;
  return (
    hasAnalysisKindRefSchemaContract() &&
    hasJobRefSchemaContract() &&
    hasOperationRefSchemaContract() &&
    hasPrincipalRefSchemaContract() &&
    hasProjectRefSchemaContract() &&
    hasFingerprintSchemaContract() &&
    hasPropertySchemaRef(JOB_SNAPSHOT_SCHEMA, "actor_ref", "PrincipalRef") &&
    hasPropertySchemaRef(
      JOB_SNAPSHOT_SCHEMA,
      "analysis_kind_ref",
      "AnalysisKindRef"
    ) &&
    hasPropertySchemaRef(JOB_SNAPSHOT_SCHEMA, "created_at", "PublicDateTime") &&
    hasPropertySchemaRef(
      JOB_SNAPSHOT_SCHEMA,
      "description",
      "JobDescription"
    ) &&
    hasPropertySchemaRef(JOB_SNAPSHOT_SCHEMA, "job_ref", "JobRef") &&
    hasPropertySchemaRef(JOB_SNAPSHOT_SCHEMA, "operation_ref", "OperationRef") &&
    hasPropertySchemaRef(JOB_SNAPSHOT_SCHEMA, "project_ref", "ProjectRef") &&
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

function hasJobRefSchemaContract(
  source: PublicContractSource = PUBLIC_CONTRACT_SOURCE
): boolean {
  return hasStringSchemaContract("JobRef", "bounded", source);
}

function hasProjectRefSchemaContract(): boolean {
  return hasStringSchemaContract("ProjectRef", "bounded");
}

function hasOperationRefSchemaContract(): boolean {
  return hasStringSchemaContract("OperationRef", "bounded");
}

function hasPrincipalRefSchemaContract(
  source: PublicContractSource = PUBLIC_CONTRACT_SOURCE
): boolean {
  return hasStringSchemaContract("PrincipalRef", "bounded", source);
}

function hasJobCancellationOperationRefSchemaContract(
  source: PublicContractSource = PUBLIC_CONTRACT_SOURCE
): boolean {
  return hasStringSchemaContract(
    "JobCancellationOperationRef",
    "pattern-only",
    source
  );
}

function hasAnalysisKindNameSchemaContract(): boolean {
  try {
    const contract = requireBoundedPublicStringExclusionContract(
      "AnalysisKindName"
    );
    return contract.minLength === 1;
  } catch {
    return false;
  }
}

function hasProviderRefSchemaContract(): boolean {
  return hasStringSchemaContract("ProviderRef", "bounded");
}

function hasJobSpecificationSchema(): boolean {
  const schema = PUBLIC_CONTRACT_SOURCE.getSchema(JOB_SPECIFICATION_SCHEMA);
  return (
    schema !== undefined &&
    hasOnlySchemaKeys(schema, [
      "$ref",
      "x-nmr-max-canonical-envelope-bytes",
      "x-nmr-schema-id"
    ]) &&
    schema.$ref === `#/components/schemas/${JSON_INTEGER_TREE_SCHEMA}` &&
    typeof schema["x-nmr-schema-id"] === "string" &&
    isPositiveInteger(schema["x-nmr-max-canonical-envelope-bytes"])
  );
}

const JSON_SCHEMA_ANNOTATION_KEYS = new Set([
  "$comment",
  "deprecated",
  "description",
  "examples",
  "readOnly",
  "title",
  "writeOnly"
]);

function hasOnlySchemaKeys(
  schema: Record<string, unknown>,
  requiredSemanticKeys: readonly string[]
): boolean {
  const semanticKeys = new Set(requiredSemanticKeys);
  return requiredSemanticKeys.every((name) => name in schema) &&
    Object.keys(schema).every(
      (name) => semanticKeys.has(name) ||
        JSON_SCHEMA_ANNOTATION_KEYS.has(name) ||
        name.startsWith("x-")
    );
}

function hasAnalysisKindRefSchemaContract(): boolean {
  return hasStringSchemaContract("AnalysisKindRef", "bounded");
}

function hasFingerprintSchemaContract(
  source: PublicContractSource = PUBLIC_CONTRACT_SOURCE
): boolean {
  return hasStringSchemaContract("Fingerprint", "fixed-length", source);
}

function hasStringSchemaContract(
  schemaName: string,
  shape: "pattern-only" | "bounded" | "fixed-length",
  source: PublicContractSource = PUBLIC_CONTRACT_SOURCE
): boolean {
  try {
    const contract = readPublicStringSchemaContract(
      source.getSchema(schemaName),
      `API contract ${schemaName}`
    );
    if (shape === "pattern-only") return true;
    return contract.minLength !== undefined &&
      contract.maxLength !== undefined &&
      (shape !== "fixed-length" || contract.minLength === contract.maxLength);
  } catch {
    return false;
  }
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
  propertySchemaName: string,
  source: PublicContractSource = PUBLIC_CONTRACT_SOURCE
): boolean {
  const properties = source.getSchema(schemaName)?.properties;
  const property = isRecord(properties) ? properties[propertyName] : undefined;
  return (
    isRecord(property) &&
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
    hasFingerprintSchemaContract() &&
    hasProviderRefSchemaContract() &&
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
    hasFingerprintSchemaContract() &&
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
    property.maxLength ===
      canonicalBase64EncodedLength(getAnalysisResultMaxBytes()) &&
    property.pattern === CANONICAL_BASE64_PATTERN &&
    property.contentEncoding === "base64"
  );
}

function canonicalBase64EncodedLength(decodedByteLength: number): number {
  return 4 * Math.ceil(decodedByteLength / 3);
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
    throw new RequestInputError({
      code: "job-create-specification-invalid-string"
    });
  }
  if (typeof value === "number") {
    // Browser JSON numbers outside Number.isSafeInteger cannot be preserved as
    // exact integer values, so reject them before signing.
    if (Number.isSafeInteger(value)) return jsonInteger(value);
    throw new RequestInputError({
      code: "job-create-specification-invalid-tree"
    });
  }
  if (Array.isArray(value)) {
    assertSpecificationContainerDepth(depth, maximumDepth);
    const items = jsonArrayDataItems(value);
    if (items === undefined) {
      throw new RequestInputError({
        code: "job-create-specification-invalid-tree"
      });
    }
    return items.map((item) =>
      normalizeJsonIntegerTree(item, maximumDepth, depth + 1)
    );
  }
  if (!isPlainJsonObject(value)) {
    throw new RequestInputError({
      code: "job-create-specification-invalid-tree"
    });
  }
  assertSpecificationContainerDepth(depth, maximumDepth);
  const normalized: Record<string, JsonIntegerTree> = Object.create(null);
  for (const [key, descriptor] of Object.entries(
    Object.getOwnPropertyDescriptors(value)
  )) {
    if (!descriptor.enumerable) continue;
    if (!isWellFormedUnicode(key)) {
      throw new RequestInputError({
        code: "job-create-specification-invalid-object-name"
      });
    }
    if (!("value" in descriptor)) {
      throw new RequestInputError({
        code: "job-create-specification-invalid-tree"
      });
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
        throw new RequestInputError({
          code: "job-create-specification-too-deep",
          maximumDepth: specificationMaximumDepth
        });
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
    throw new RequestInputError({
      code: "job-create-specification-too-deep",
      maximumDepth
    });
  }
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
  operation: PublicApiOperation,
  source: PublicContractSource = PUBLIC_CONTRACT_SOURCE
): boolean {
  return requiresNmrHttpSignatures(
    operation.security === undefined
      ? source.security
      : operation.security,
    source
  );
}

function requiresNmrHttpSignatures(
  security: unknown,
  source: PublicContractSource
): boolean {
  const signature = source.getSecurityScheme("NmrSignature");
  const signatureInput = source.getSecurityScheme("NmrSignatureInput");
  if (
    !isNmrSignatureHeaderScheme(signature, "Signature") ||
    !isNmrSignatureHeaderScheme(signatureInput, "Signature-Input")
  ) {
    return false;
  }
  if (!Array.isArray(security) || security.length !== 1) {
    return false;
  }
  const requirement = security[0];
  return isRecord(requirement) &&
    hasExactKeys(requirement, ["NmrSignature", "NmrSignatureInput"]) &&
    Array.isArray(requirement.NmrSignature) &&
    requirement.NmrSignature.length === 0 &&
    Array.isArray(requirement.NmrSignatureInput) &&
    requirement.NmrSignatureInput.length === 0;
}

function isNmrSignatureHeaderScheme(
  scheme: Record<string, unknown> | undefined,
  headerName: "Signature" | "Signature-Input"
): boolean {
  return scheme?.type === "apiKey" &&
    scheme.in === "header" &&
    scheme.name === headerName;
}

const PROJECT_LIST_CONTRACT_OPERATION = admitProjectListContractOperation();
const ANALYSIS_KIND_LIST_CONTRACT_OPERATION =
  admitAnalysisKindListContractOperation();
const JOB_ANALYSIS_RESULT_LIST_CONTRACT_OPERATION =
  admitJobAnalysisResultListContractOperation();
const JOB_ANALYSIS_RESULT_READ_CONTRACT_OPERATION =
  admitJobAnalysisResultReadContractOperation();
const JOB_CREATE_CONTRACT_OPERATION = admitJobCreateContractOperation();
const JOB_DESCRIPTION_UPDATE_CONTRACT_OPERATION =
  admitJobDescriptionUpdateContractOperation();
const JOB_LIST_CONTRACT_OPERATION = admitJobListContractOperation();
const JOB_READ_CONTRACT_OPERATION = admitJobReadContractOperation();
