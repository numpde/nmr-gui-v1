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
  isAnalysisProviderListCursorToken,
  isAnalysisResultListCursorToken,
  isExecutionAttemptListCursorToken,
  isJobListCursorToken,
  isProjectListCursorToken,
  type AnalysisKindListCursorToken,
  type AnalysisProviderListCursorToken,
  type AnalysisResultListCursorToken,
  type ExecutionAttemptListCursorToken,
  type JobListCursorToken,
  type ProjectListCursorToken
} from "./list-cursor-token";
import {
  isAnalysisResultRef,
  type AnalysisResultRef
} from "./analysis-result-ref";
import {
  isJobRef,
  requireJobRef,
  type JobRef
} from "./job-ref";
import { isProviderRef, type ProviderRef } from "./provider-ref";
import {
  isJobAdmissionState,
  type JobAdmissionState
} from "./job-state";
import {
  jobDescriptionErrorKind,
  isJobDescription,
  type JobDescription
} from "./job-description";
import {
  JOB_SPECIFICATION_SCHEMA_ID,
  jobSpecificationErrorKind,
  isJobSpecification,
  type JobSpecification
} from "./job-specification";
import { hasExactKeys, isRecord } from "../protocol/object-shape";
import { CANONICAL_BASE64_PATTERN } from "../protocol/canonical-base64";
import {
  DuplicateJsonObjectNameError,
  parseJsonWithUniqueObjectNames
} from "../protocol/strict-json";
import { utf8ByteLength } from "../protocol/unicode";
import { encodeQueryComponent } from "../protocol/query-component";
import {
  createOperationProblemResponseContract,
  type ProblemResponseContract
} from "./problem-response";
import {
  createNmrApiTopologyResponseContract,
  type NmrApiTopologyResponseContract
} from "./nmr-api-topology-header";
import {
  hasJsonContentSchemaReferenceTo,
  isPublicSchemaReferenceTo,
  PUBLIC_CONTRACT_SOURCE,
  requirePublicApiOperation,
  requireBoundedPublicStringExclusionContract,
  requirePublicComponentSchemaId,
  readPublicOperationAuthorizationActions,
  readPublicStringSchemaContract,
  type PublicApiOperation,
  type PublicContractSource
} from "./public-contract-source";
import { RequestInputError } from "./request-input-error";
import {
  hasStandardNoStoreHeaders,
  isStandardJsonSuccessResponse
} from "./standard-json-response";
const AUTHENTICATION_VERIFICATION_PATH_TEMPLATE =
  "/v1/authentication/verify";
const AUTHENTICATION_VERIFICATION_EXTENSIONS = new Set([
  "x-nmr-route-name",
  "x-nmr-authorization-actions",
  "x-nmr-requires-content-digest",
  "x-nmr-max-request-body-bytes",
  "x-nmr-max-query-bytes",
  "x-nmr-max-response-bytes"
]);
const JOB_CREATE_PATH_TEMPLATE = "/v1/jobs";
const JOB_LIST_PATH_TEMPLATE = "/v1/jobs";
const JOB_READ_PATH_TEMPLATE = "/v1/jobs/{job_ref}";
const JOB_DESCRIPTION_UPDATE_PATH_TEMPLATE = "/v1/jobs/{job_ref}";
const JOB_STATE_UPDATE_PATH_TEMPLATE = "/v1/jobs/{job_ref}/state";
const JOB_DELETION_PATH_TEMPLATE = "/v1/jobs/{job_ref}";
const JOB_CANCELLATION_PATH_TEMPLATE =
  "/v1/jobs/{job_ref}/cancellation";
const PROJECT_LIST_PATH_TEMPLATE = "/v1/projects";
const ANALYSIS_KIND_LIST_PATH_TEMPLATE = "/v1/analysis-kinds";
const ANALYSIS_PROVIDER_LIST_PATH_TEMPLATE = "/v1/providers";
const JOB_PROVIDER_SELECTION_PATH_TEMPLATE =
  "/v1/jobs/{job_ref}/providers";
const JOB_ANALYSIS_RESULT_LIST_PATH_TEMPLATE =
  "/v1/jobs/{job_ref}/analysis-results";
const JOB_ANALYSIS_RESULT_READ_PATH_TEMPLATE =
  "/v1/jobs/{job_ref}/analysis-results/{analysis_result_ref}";
const JOB_EXECUTION_ATTEMPT_LIST_PATH_TEMPLATE =
  "/v1/jobs/{job_ref}/execution-attempts";
const JOB_CREATE_REQUEST_SCHEMA = "JobCreateRequestV1";
const JOB_SPECIFICATION_SCHEMA = "JobSpecificationV1";
const JOB_CREATE_RESPONSE_SCHEMA = "JobCreateResponseV1";
const JOB_LIST_RESPONSE_SCHEMA = "JobListResponseV1";
const JOB_READ_REQUEST_SCHEMA = "JobReadRequestV1";
const JOB_READ_RESPONSE_SCHEMA = "JobReadResponseV1";
const JOB_DESCRIPTION_UPDATE_REQUEST_SCHEMA =
  "JobDescriptionUpdateRequestV1";
const JOB_DESCRIPTION_UPDATE_RESPONSE_SCHEMA =
  "JobDescriptionUpdateResponseV1";
const JOB_STATE_UPDATE_REQUEST_SCHEMA = "JobStateUpdateRequestV1";
const JOB_STATE_UPDATE_RESPONSE_SCHEMA = "JobStateUpdateResponseV1";
const JOB_ADMISSION_STATE_SCHEMA = "JobAdmissionState";
const JOB_CANCELLATION_REQUEST_SCHEMA = "JobCancellationRequestV1";
const JOB_CANCELLATION_RESPONSE_SCHEMA = "JobCancellationResponseV1";
const JOB_SNAPSHOT_SCHEMA = "JobSnapshotV1";
const PROJECT_LIST_RESPONSE_SCHEMA = "ProjectListResponseV1";
const PROJECT_ITEM_SCHEMA = "ProjectSnapshotV1";
const ANALYSIS_KIND_LIST_RESPONSE_SCHEMA = "AnalysisKindListResponseV1";
const ANALYSIS_KIND_ITEM_SCHEMA = "AnalysisKindItemV1";
const ANALYSIS_PROVIDER_LIST_REQUEST_SCHEMA =
  "AnalysisProviderListRequestV1";
const ANALYSIS_PROVIDER_LIST_RESPONSE_SCHEMA =
  "AnalysisProviderListResponseV1";
const ANALYSIS_PROVIDER_ITEM_SCHEMA = "AnalysisProviderItemV1";
const JOB_PROVIDER_SELECTION_READ_REQUEST_SCHEMA =
  "JobProviderSelectionReadRequestV1";
const JOB_PROVIDER_SELECTION_UPDATE_REQUEST_SCHEMA =
  "JobProviderSelectionUpdateRequestV1";
const JOB_PROVIDER_SELECTION_RESPONSE_SCHEMA =
  "JobProviderSelectionResponseV1";
const JOB_PROVIDER_SELECTION_SCHEMA = "JobProviderSelection";
const JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA =
  "JobAnalysisResultListResponseV1";
const JOB_ANALYSIS_RESULT_LIST_REQUEST_SCHEMA =
  "JobAnalysisResultListRequestV1";
const ANALYSIS_RESULT_LIST_ITEM_SCHEMA = "AnalysisResultListItemV1";
const JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA =
  "JobAnalysisResultReadResponseV1";
const JOB_ANALYSIS_RESULT_READ_REQUEST_SCHEMA =
  "JobAnalysisResultReadRequestV1";
const JOB_EXECUTION_ATTEMPT_LIST_REQUEST_SCHEMA =
  "JobExecutionAttemptListRequestV1";
const JOB_EXECUTION_ATTEMPT_LIST_RESPONSE_SCHEMA =
  "JobExecutionAttemptListResponseV1";
const EXECUTION_ATTEMPT_LIST_ITEM_SCHEMA = "ExecutionAttemptListItemV1";
const PROVIDER_EXECUTION_CONDITION_SCHEMA = "ProviderExecutionConditionV1";
const PROVIDER_EXECUTION_FAILURE_SCHEMA = "ProviderExecutionFailureV1";
const JOB_CREATE_REQUEST_KEYS = [
  "operation_ref",
  "project_ref",
  "analysis_kind_ref",
  "description",
  "specification"
];
export const JOB_CREATE_RESPONSE_SCHEMA_ID = requirePublicComponentSchemaId(
  JOB_CREATE_RESPONSE_SCHEMA
);
export const JOB_CREATE_REQUEST_SCHEMA_ID = requirePublicComponentSchemaId(
  JOB_CREATE_REQUEST_SCHEMA
);
export { JOB_SPECIFICATION_SCHEMA_ID } from "./job-specification";
export const JOB_CREATE_RESPONSE_KEYS = Object.freeze([
  "schema_id",
  "submitter_ref",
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
export const JOB_READ_RESPONSE_KEYS = Object.freeze([
  "schema_id",
  "job",
  "specification"
] as const);
const JOB_READ_REQUEST_SCHEMA_ID = requirePublicComponentSchemaId(
  JOB_READ_REQUEST_SCHEMA
);
const JOB_READ_REQUEST_KEYS = ["job_ref"] as const;
const JOB_DESCRIPTION_UPDATE_REQUEST_KEYS = ["description"] as const;
export const JOB_DESCRIPTION_UPDATE_RESPONSE_KEYS = Object.freeze([
  "schema_id",
  "job"
] as const);
export const JOB_DESCRIPTION_UPDATE_REQUEST_SCHEMA_ID =
  requirePublicComponentSchemaId(JOB_DESCRIPTION_UPDATE_REQUEST_SCHEMA);
export const JOB_DESCRIPTION_UPDATE_RESPONSE_SCHEMA_ID =
  requirePublicComponentSchemaId(JOB_DESCRIPTION_UPDATE_RESPONSE_SCHEMA);
const JOB_STATE_UPDATE_REQUEST_KEYS = ["state"] as const;
export const JOB_STATE_UPDATE_RESPONSE_KEYS = Object.freeze([
  "schema_id",
  "job"
] as const);
export const JOB_STATE_UPDATE_REQUEST_SCHEMA_ID =
  requirePublicComponentSchemaId(JOB_STATE_UPDATE_REQUEST_SCHEMA);
export const JOB_STATE_UPDATE_RESPONSE_SCHEMA_ID =
  requirePublicComponentSchemaId(JOB_STATE_UPDATE_RESPONSE_SCHEMA);
export const JOB_CANCELLATION_REQUEST_SCHEMA_ID =
  requirePublicComponentSchemaId(JOB_CANCELLATION_REQUEST_SCHEMA);
const JOB_CANCELLATION_REQUEST_KEYS = ["job_ref"] as const;
export const JOB_CANCELLATION_RESPONSE_SCHEMA_ID =
  requirePublicComponentSchemaId(JOB_CANCELLATION_RESPONSE_SCHEMA);
export const JOB_CANCELLATION_RESPONSE_KEYS = Object.freeze([
  "schema_id",
  "job"
] as const);
export const JOB_SNAPSHOT_KEYS = Object.freeze([
  "submitter_ref",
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
export const PROJECT_ITEM_KEYS = Object.freeze([
  "project_ref",
  "description"
] as const);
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
const ANALYSIS_PROVIDER_LIST_PAGINATION = requireListPaginationContract(
  ANALYSIS_PROVIDER_LIST_PATH_TEMPLATE,
  "analysis-provider-list"
);
export const ANALYSIS_PROVIDER_LIST_REQUEST_SCHEMA_ID =
  requirePublicComponentSchemaId(ANALYSIS_PROVIDER_LIST_REQUEST_SCHEMA);
export const ANALYSIS_PROVIDER_LIST_RESPONSE_SCHEMA_ID =
  requirePublicComponentSchemaId(ANALYSIS_PROVIDER_LIST_RESPONSE_SCHEMA);
export const ANALYSIS_PROVIDER_LIST_RESPONSE_KEYS = Object.freeze([
  "schema_id",
  "providers",
  "next_cursor"
] as const);
export const ANALYSIS_PROVIDER_ITEM_KEYS = Object.freeze([
  "provider_ref",
  "display_name",
  "provider_description",
  "offering_description",
  "last_hello_at"
] as const);
export const ANALYSIS_PROVIDER_LIST_DEFAULT_LIMIT =
  ANALYSIS_PROVIDER_LIST_PAGINATION.defaultLimit;
export const ANALYSIS_PROVIDER_LIST_MAX_ITEMS =
  ANALYSIS_PROVIDER_LIST_PAGINATION.maxItems;
export const JOB_PROVIDER_SELECTION_READ_REQUEST_SCHEMA_ID =
  requirePublicComponentSchemaId(JOB_PROVIDER_SELECTION_READ_REQUEST_SCHEMA);
export const JOB_PROVIDER_SELECTION_UPDATE_REQUEST_SCHEMA_ID =
  requirePublicComponentSchemaId(JOB_PROVIDER_SELECTION_UPDATE_REQUEST_SCHEMA);
export const JOB_PROVIDER_SELECTION_RESPONSE_SCHEMA_ID =
  requirePublicComponentSchemaId(JOB_PROVIDER_SELECTION_RESPONSE_SCHEMA);
export const JOB_PROVIDER_SELECTION_RESPONSE_KEYS = Object.freeze([
  "schema_id",
  "provider_refs"
] as const);
const JOB_PROVIDER_SELECTION_UPDATE_REQUEST_KEYS = ["provider_refs"] as const;
export const JOB_PROVIDER_SELECTION_MAX_ITEMS =
  requireJobProviderSelectionMaxItems();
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
  "execution_attempt_ref",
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
  "execution_attempt_ref",
  "provider_ref",
  "result_schema_id",
  "result_fingerprint",
  "result_byte_length",
  "created_at",
  "canonical_result_base64"
] as const);
export const JOB_EXECUTION_ATTEMPT_LIST_RESPONSE_SCHEMA_ID =
  requirePublicComponentSchemaId(JOB_EXECUTION_ATTEMPT_LIST_RESPONSE_SCHEMA);
export const JOB_EXECUTION_ATTEMPT_LIST_RESPONSE_KEYS = Object.freeze([
  "schema_id",
  "job_ref",
  "attempts",
  "next_cursor"
] as const);
export const EXECUTION_ATTEMPT_LIST_ITEM_REQUIRED_KEYS = Object.freeze([
  "execution_attempt_ref",
  "provider_ref",
  "state",
  "started_at",
  "updated_at",
  "provider_condition"
] as const);
export const EXECUTION_ATTEMPT_LIST_ITEM_KEYS = Object.freeze([
  ...EXECUTION_ATTEMPT_LIST_ITEM_REQUIRED_KEYS,
  "provider_failure"
] as const);
export const PROVIDER_EXECUTION_CONDITION_KEYS = Object.freeze([
  "code",
  "observed_at"
] as const);
export const PROVIDER_EXECUTION_FAILURE_KEYS = Object.freeze([
  "code",
  "message"
] as const);
const JOB_EXECUTION_ATTEMPT_LIST_PAGINATION = requireListPaginationContract(
  JOB_EXECUTION_ATTEMPT_LIST_PATH_TEMPLATE,
  "job-execution-attempt-list"
);
export const JOB_EXECUTION_ATTEMPT_LIST_MAX_ITEMS =
  JOB_EXECUTION_ATTEMPT_LIST_PAGINATION.maxItems;
export const JOB_EXECUTION_ATTEMPT_LIST_DEFAULT_LIMIT =
  JOB_EXECUTION_ATTEMPT_LIST_PAGINATION.defaultLimit;
const CONTENT_DIGEST_PARAMETER_REF =
  "#/components/parameters/ContentDigestHeader";
type ApiOperation<Method extends "DELETE" | "GET" | "PATCH" | "POST" | "PUT"> = Readonly<{
  method: Method;
  pathTemplate: string;
  requestBody: "none" | "json";
  maxResponseBytes: number;
  topologyResponse: NmrApiTopologyResponseContract;
  problemResponse: ProblemResponseContract;
}>;

type AdmittedPublicApiOperation = Readonly<{
  operation: PublicApiOperation;
  topologyResponse: NmrApiTopologyResponseContract;
  problemResponse: ProblemResponseContract;
}>;

type AuthenticationVerificationOperation = Readonly<{
  method: "GET";
  pathTemplate: typeof AUTHENTICATION_VERIFICATION_PATH_TEMPLATE;
  requestBody: "none";
  success: Readonly<{
    kind: "no-content";
    httpStatus: 204;
    cacheControl: "no-store";
    maxResponseBytes: number;
  }>;
  topologyResponse: NmrApiTopologyResponseContract;
  problemResponse: ProblemResponseContract;
}>;

type MutationExecutionContract<Method extends "DELETE" | "PATCH" | "POST" | "PUT"> = Readonly<{
  operation: ApiOperation<Method>;
  isDefinitiveRejectionStatus: (httpStatus: number) => boolean;
}>;

type MutationApiContract<Method extends "PATCH" | "POST" | "PUT"> =
  MutationExecutionContract<Method> & Readonly<{
    contractOperation: PublicApiOperation;
  }>;

export type JobCancellationContract = MutationExecutionContract<"PUT">;
export type JobDeletionContract = Readonly<{
  operation: Omit<ApiOperation<"DELETE">, "maxResponseBytes"> & Readonly<{
    success: Readonly<{
      kind: "no-content";
      httpStatus: 204;
      cacheControl: "no-store";
      maxResponseBytes: number;
    }>;
  }>;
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
  const topologyResponse = createNmrApiTopologyResponseContract(
    operation,
    source
  );
  const problemResponse = createOperationProblemResponseContract(
    operation
  );
  const maxResponseBytes = operation["x-nmr-max-response-bytes"];
  if (
    operation["x-nmr-route-name"] !== "authentication_verify" ||
    !operationRequiresNmrHttpSignatures(operation, source) ||
    operation["x-nmr-requires-content-digest"] !== false ||
    operation["x-nmr-max-request-body-bytes"] !== 0 ||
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
  return Object.freeze({
    method: "GET",
    pathTemplate: AUTHENTICATION_VERIFICATION_PATH_TEMPLATE,
    requestBody: "none",
    success: Object.freeze({
      kind: "no-content",
      httpStatus: 204,
      cacheControl: "no-store",
      maxResponseBytes
    }),
    topologyResponse,
    problemResponse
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
    JOB_LIST_CONTRACT_OPERATION
  );
}

export function getJobReadOperation(): ApiOperation<"GET"> {
  return jsonApiOperation(
    "GET",
    JOB_READ_PATH_TEMPLATE,
    JOB_READ_CONTRACT_OPERATION
  );
}

export function getJobDescriptionUpdateOperation(): ApiOperation<"PATCH"> {
  return JOB_DESCRIPTION_UPDATE_CONTRACT.operation;
}

export function getJobStateUpdateOperation(): ApiOperation<"PUT"> {
  return JOB_STATE_UPDATE_CONTRACT.operation;
}

export function getJobCancellationOperation(): ApiOperation<"PUT"> {
  return JOB_CANCELLATION_CONTRACT.operation;
}

export function getJobDeletionOperation(): JobDeletionContract["operation"] {
  return JOB_DELETION_CONTRACT.operation;
}

export function getJobCreateOperation(): ApiOperation<"POST"> {
  return JOB_CREATE_CONTRACT.operation;
}

export function isDefinitiveJobCreateRejectionStatus(
  httpStatus: number
): boolean {
  return JOB_CREATE_CONTRACT.isDefinitiveRejectionStatus(httpStatus);
}

export function isDefinitiveJobCancellationRejectionStatus(
  httpStatus: number
): boolean {
  return JOB_CANCELLATION_CONTRACT.isDefinitiveRejectionStatus(httpStatus);
}

export function isDefinitiveJobDeletionRejectionStatus(
  httpStatus: number
): boolean {
  return JOB_DELETION_CONTRACT.isDefinitiveRejectionStatus(httpStatus);
}

export function isDefinitiveJobDescriptionUpdateRejectionStatus(
  httpStatus: number
): boolean {
  return JOB_DESCRIPTION_UPDATE_CONTRACT.isDefinitiveRejectionStatus(httpStatus);
}

export function isDefinitiveJobStateUpdateRejectionStatus(
  httpStatus: number
): boolean {
  return JOB_STATE_UPDATE_CONTRACT.isDefinitiveRejectionStatus(httpStatus);
}

export function getProjectListOperation(): ApiOperation<"GET"> {
  return jsonApiOperation(
    "GET",
    PROJECT_LIST_PATH_TEMPLATE,
    PROJECT_LIST_CONTRACT_OPERATION
  );
}

export function getAnalysisKindListOperation(): ApiOperation<"GET"> {
  return jsonApiOperation(
    "GET",
    ANALYSIS_KIND_LIST_PATH_TEMPLATE,
    ANALYSIS_KIND_LIST_CONTRACT_OPERATION
  );
}

export function getAnalysisProviderListOperation(): ApiOperation<"GET"> {
  return jsonApiOperation(
    "GET",
    ANALYSIS_PROVIDER_LIST_PATH_TEMPLATE,
    ANALYSIS_PROVIDER_LIST_CONTRACT_OPERATION
  );
}

export function getJobProviderSelectionReadOperation(): ApiOperation<"GET"> {
  return jsonApiOperation(
    "GET",
    JOB_PROVIDER_SELECTION_PATH_TEMPLATE,
    JOB_PROVIDER_SELECTION_READ_CONTRACT_OPERATION
  );
}

export function getJobProviderSelectionUpdateOperation(): ApiOperation<"PUT"> {
  return JOB_PROVIDER_SELECTION_UPDATE_CONTRACT.operation;
}

export function isDefinitiveJobProviderSelectionUpdateRejectionStatus(
  httpStatus: number
): boolean {
  return JOB_PROVIDER_SELECTION_UPDATE_CONTRACT.isDefinitiveRejectionStatus(
    httpStatus
  );
}

export function getJobAnalysisResultListOperation(): ApiOperation<"GET"> {
  return jsonApiOperation(
    "GET",
    JOB_ANALYSIS_RESULT_LIST_PATH_TEMPLATE,
    JOB_ANALYSIS_RESULT_LIST_CONTRACT_OPERATION
  );
}

export function getJobExecutionAttemptListOperation(): ApiOperation<"GET"> {
  return jsonApiOperation(
    "GET",
    JOB_EXECUTION_ATTEMPT_LIST_PATH_TEMPLATE,
    JOB_EXECUTION_ATTEMPT_LIST_CONTRACT_OPERATION
  );
}

export function getJobAnalysisResultReadOperation(): ApiOperation<"GET"> {
  return jsonApiOperation(
    "GET",
    JOB_ANALYSIS_RESULT_READ_PATH_TEMPLATE,
    JOB_ANALYSIS_RESULT_READ_CONTRACT_OPERATION
  );
}

function jsonApiOperation<Method extends "DELETE" | "GET" | "PATCH" | "POST" | "PUT">(
  method: Method,
  pathTemplate: string,
  admitted: AdmittedPublicApiOperation
): ApiOperation<Method> {
  const { operation, topologyResponse, problemResponse } = admitted;
  const maxResponseBytes = operation["x-nmr-max-response-bytes"];
  if (!isPositiveInteger(maxResponseBytes)) {
    throw new Error(
      "API contract JSON operation must publish a positive response byte limit."
    );
  }
  return {
    method,
    pathTemplate,
    requestBody: operationRequestBody(admitted.operation),
    maxResponseBytes,
    topologyResponse,
    problemResponse
  };
}

function operationRequestBody(operation: PublicApiOperation): "none" | "json" {
  if (
    operation["x-nmr-requires-content-digest"] === false &&
    operation.requestBody === undefined
  ) {
    return "none";
  }
  if (
    operation["x-nmr-requires-content-digest"] === true &&
    isRecord(operation.requestBody)
  ) {
    return "json";
  }
  throw new Error(
    "API contract operation must publish one coherent request-body profile."
  );
}

function admitPublicApiOperation(
  operation: PublicApiOperation,
  source: PublicContractSource = PUBLIC_CONTRACT_SOURCE
): AdmittedPublicApiOperation {
  const topologyResponse = createNmrApiTopologyResponseContract(
    operation,
    source
  );
  const problemResponse = createOperationProblemResponseContract(
    operation
  );
  return Object.freeze({ operation, topologyResponse, problemResponse });
}

function admitProjectListContractOperation(): AdmittedPublicApiOperation {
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
    !hasPropertySchemaRef(
      PROJECT_ITEM_SCHEMA,
      "description",
      "ProjectDescription"
    ) ||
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
  return admitPublicApiOperation(operation);
}

function admitAnalysisKindListContractOperation(): AdmittedPublicApiOperation {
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
  return admitPublicApiOperation(operation);
}

function admitAnalysisProviderListContractOperation(): AdmittedPublicApiOperation {
  const operation = getContractGetOperation(
    ANALYSIS_PROVIDER_LIST_PATH_TEMPLATE,
    "analysis-provider-list"
  );
  assertDiscoveryGetOperation(operation, "analysis-provider-list");
  if (
    !hasAnalysisProviderListQuery(operation) ||
    !hasAnalysisProviderListSchemas(operation)
  ) {
    throw new Error(
      "API contract analysis-provider-list operation and schemas must keep the reviewed shapes."
    );
  }
  return admitPublicApiOperation(operation);
}

function hasAnalysisProviderListQuery(operation: PublicApiOperation): boolean {
  return hasAnalysisProviderScopeQuery(operation) &&
    hasAnalysisProviderPaginationQuery(operation);
}

function hasAnalysisProviderScopeQuery(operation: PublicApiOperation): boolean {
  return hasRequiredQueryParameter(operation.parameters, "project_ref") &&
    hasQueryParameterSchemaRef(operation.parameters, "project_ref", "ProjectRef") &&
    hasRequiredQueryParameter(operation.parameters, "analysis_kind_ref") &&
    hasQueryParameterSchemaRef(
      operation.parameters,
      "analysis_kind_ref",
      "AnalysisKindRef"
    );
}

function hasAnalysisProviderPaginationQuery(
  operation: PublicApiOperation
): boolean {
  return hasOptionalIntegerQueryParameter(
      operation.parameters,
      "limit",
      1,
      ANALYSIS_PROVIDER_LIST_MAX_ITEMS,
      ANALYSIS_PROVIDER_LIST_DEFAULT_LIMIT
    ) && hasOptionalQueryParameter(operation.parameters, "cursor") &&
    hasCursorTokenQuerySchemaRef(
      operation.parameters,
      "AnalysisProviderListCursorToken"
    );
}

function hasAnalysisProviderListSchemas(operation: PublicApiOperation): boolean {
  return operation["x-nmr-request-schema-id"] ===
      ANALYSIS_PROVIDER_LIST_REQUEST_SCHEMA_ID &&
    operation["x-nmr-response-schema-id"] ===
      ANALYSIS_PROVIDER_LIST_RESPONSE_SCHEMA_ID &&
    hasAnalysisProviderListResponseSchema(operation);
}

function hasAnalysisProviderListResponseSchema(
  operation: PublicApiOperation
): boolean {
  return hasAnalysisProviderResponseEnvelope(operation) &&
    hasAnalysisProviderResponseContents();
}

function hasAnalysisProviderResponseEnvelope(
  operation: PublicApiOperation
): boolean {
  return hasStandardJsonSuccessResponse(
      operation,
      "200",
      ANALYSIS_PROVIDER_LIST_RESPONSE_SCHEMA
    ) && hasSchemaIdConst(
      ANALYSIS_PROVIDER_LIST_RESPONSE_SCHEMA,
      ANALYSIS_PROVIDER_LIST_RESPONSE_SCHEMA_ID
    ) && hasClosedObjectSchema(
      ANALYSIS_PROVIDER_LIST_RESPONSE_SCHEMA,
      ANALYSIS_PROVIDER_LIST_RESPONSE_KEYS
    );
}

function hasAnalysisProviderResponseContents(): boolean {
  return hasArrayItemSchema(
      ANALYSIS_PROVIDER_LIST_RESPONSE_SCHEMA,
      "providers",
      ANALYSIS_PROVIDER_ITEM_SCHEMA,
      ANALYSIS_PROVIDER_LIST_MAX_ITEMS
    ) && hasNullablePropertySchemaRef(
      ANALYSIS_PROVIDER_LIST_RESPONSE_SCHEMA,
      "next_cursor",
      "AnalysisProviderListCursorToken"
    ) && hasAnalysisProviderItemSchema();
}

function hasAnalysisProviderItemSchema(): boolean {
  return hasClosedObjectSchema(
    ANALYSIS_PROVIDER_ITEM_SCHEMA,
    ANALYSIS_PROVIDER_ITEM_KEYS
  ) && hasAnalysisProviderItemIdentity() &&
    hasAnalysisProviderItemPresentation();
}

function hasAnalysisProviderItemIdentity(): boolean {
  return hasPropertySchemaRef(
    ANALYSIS_PROVIDER_ITEM_SCHEMA,
    "provider_ref",
    "ProviderRef"
  ) && hasPropertySchemaRef(
    ANALYSIS_PROVIDER_ITEM_SCHEMA,
    "last_hello_at",
    "PublicDateTime"
  ) && hasProviderRefSchemaContract();
}

function hasAnalysisProviderItemPresentation(): boolean {
  return hasPropertySchemaRef(
    ANALYSIS_PROVIDER_ITEM_SCHEMA,
    "display_name",
    "ProviderDirectoryDisplayName"
  ) && hasPropertySchemaRef(
    ANALYSIS_PROVIDER_ITEM_SCHEMA,
    "provider_description",
    "ProviderDirectoryDescription"
  ) && hasPropertySchemaRef(
    ANALYSIS_PROVIDER_ITEM_SCHEMA,
    "offering_description",
    "ProviderOfferingDescription"
  );
}

function admitJobProviderSelectionReadContractOperation(): AdmittedPublicApiOperation {
  const operation = getContractGetOperation(
    JOB_PROVIDER_SELECTION_PATH_TEMPLATE,
    "Job-provider-selection read"
  );
  if (
    !hasJobProviderSelectionReadOperation(operation) ||
    !hasJobProviderSelectionResponseSchema(operation)
  ) {
    throw new Error(
      "API contract Job-provider-selection read operation and schemas must keep the reviewed shapes."
    );
  }
  return admitPublicApiOperation(operation);
}

function hasJobProviderSelectionReadOperation(
  operation: PublicApiOperation
): boolean {
  return operation["x-nmr-request-schema-id"] ===
      JOB_PROVIDER_SELECTION_READ_REQUEST_SCHEMA_ID &&
    operation["x-nmr-response-schema-id"] ===
      JOB_PROVIDER_SELECTION_RESPONSE_SCHEMA_ID &&
    operationRequiresNmrHttpSignatures(operation) &&
    operation["x-nmr-requires-content-digest"] === false &&
    operation["x-nmr-max-request-body-bytes"] === 0 &&
    operation["x-nmr-max-query-bytes"] === 0 &&
    Array.isArray(operation.parameters) &&
    operation.parameters.length === 1 &&
    hasRequiredPathParameterSchemaRef(
      operation.parameters,
      "job_ref",
      "JobRef"
    );
}

function hasJobProviderSelectionResponseSchema(
  operation: PublicApiOperation
): boolean {
  return hasStandardJsonSuccessResponse(
    operation,
    "200",
    JOB_PROVIDER_SELECTION_RESPONSE_SCHEMA
  ) && hasSchemaIdConst(
    JOB_PROVIDER_SELECTION_RESPONSE_SCHEMA,
    JOB_PROVIDER_SELECTION_RESPONSE_SCHEMA_ID
  ) && hasClosedObjectSchema(
    JOB_PROVIDER_SELECTION_RESPONSE_SCHEMA,
    JOB_PROVIDER_SELECTION_RESPONSE_KEYS
  ) && hasPropertySchemaRef(
    JOB_PROVIDER_SELECTION_RESPONSE_SCHEMA,
    "provider_refs",
    JOB_PROVIDER_SELECTION_SCHEMA
  );
}

function admitJobProviderSelectionUpdateContractOperation(): MutationApiContract<"PUT"> {
  const operation = requirePublicApiOperation(
    JOB_PROVIDER_SELECTION_PATH_TEMPLATE,
    "put"
  );
  readPublicOperationAuthorizationActions(
    operation,
    "API contract Job-provider-selection update operation"
  );
  if (
    !hasJobProviderSelectionUpdateOperation(operation) ||
    !hasJobProviderSelectionUpdateRequest(operation) ||
    !hasJobProviderSelectionUpdateResponse(operation)
  ) {
    throw new Error(
      "API contract Job-provider-selection update must remain one exact signed PUT."
    );
  }
  const admitted = admitPublicApiOperation(operation);
  return Object.freeze({
    contractOperation: admitted.operation,
    ...createMutationExecutionContract(
      "PUT",
      JOB_PROVIDER_SELECTION_PATH_TEMPLATE,
      admitted,
      "Job-provider-selection update",
      [200]
    )
  });
}

function hasJobProviderSelectionUpdateOperation(
  operation: PublicApiOperation
): boolean {
  return operation["x-nmr-route-name"] === "job_provider_selection_update" &&
    operation["x-nmr-request-schema-id"] ===
      JOB_PROVIDER_SELECTION_UPDATE_REQUEST_SCHEMA_ID &&
    operation["x-nmr-response-schema-id"] ===
      JOB_PROVIDER_SELECTION_RESPONSE_SCHEMA_ID &&
    operationRequiresNmrHttpSignatures(operation) &&
    operation["x-nmr-requires-content-digest"] === true &&
    isPositiveInteger(operation["x-nmr-max-request-body-bytes"]) &&
    operation["x-nmr-max-query-bytes"] === 0 &&
    Array.isArray(operation.parameters) &&
    operation.parameters.length === 2 &&
    hasRequiredContentDigestHeader(operation.parameters) &&
    hasRequiredPathParameterSchemaRef(
      operation.parameters,
      "job_ref",
      "JobRef"
    );
}

function hasJobProviderSelectionUpdateRequest(
  operation: PublicApiOperation
): boolean {
  return hasJsonRequestBodySchema(
    operation,
    JOB_PROVIDER_SELECTION_UPDATE_REQUEST_SCHEMA
  ) && hasClosedObjectSchema(
    JOB_PROVIDER_SELECTION_UPDATE_REQUEST_SCHEMA,
    JOB_PROVIDER_SELECTION_UPDATE_REQUEST_KEYS
  ) && hasPropertySchemaRef(
    JOB_PROVIDER_SELECTION_UPDATE_REQUEST_SCHEMA,
    "provider_refs",
    JOB_PROVIDER_SELECTION_SCHEMA
  );
}

function hasJobProviderSelectionUpdateResponse(
  operation: PublicApiOperation
): boolean {
  return hasJobProviderSelectionResponseSchema(operation) &&
    isRecord(operation.responses) &&
    hasOnlySuccessResponseStatuses(operation.responses, ["200"]);
}

function admitJobAnalysisResultListContractOperation(): AdmittedPublicApiOperation {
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
  return admitPublicApiOperation(operation);
}

function admitJobAnalysisResultReadContractOperation(): AdmittedPublicApiOperation {
  const operation = getContractGetOperation(
    JOB_ANALYSIS_RESULT_READ_PATH_TEMPLATE,
    "job-analysis-result-read"
  );
  if (
    !operationRequiresNmrHttpSignatures(operation) ||
    operation["x-nmr-requires-content-digest"] !== false ||
    operation["x-nmr-max-request-body-bytes"] !== 0 ||
    operation["x-nmr-max-query-bytes"] !== 0 ||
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
  return admitPublicApiOperation(operation);
}

function admitJobExecutionAttemptListContractOperation(): AdmittedPublicApiOperation {
  const operation = getContractGetOperation(
    JOB_EXECUTION_ATTEMPT_LIST_PATH_TEMPLATE,
    "job-execution-attempt-list"
  );
  assertDiscoveryGetOperation(operation, "job-execution-attempt-list");
  if (
    operation["x-nmr-route-name"] !== "job_execution_attempt_list" ||
    operation["x-nmr-request-schema-id"] !==
      requirePublicComponentSchemaId(JOB_EXECUTION_ATTEMPT_LIST_REQUEST_SCHEMA) ||
    operation["x-nmr-response-schema-id"] !==
      JOB_EXECUTION_ATTEMPT_LIST_RESPONSE_SCHEMA_ID ||
    !hasRequiredPathParameterSchemaRef(
      operation.parameters,
      "job_ref",
      "JobRef"
    ) ||
    !hasOptionalIntegerQueryParameter(
      operation.parameters,
      "limit",
      1,
      JOB_EXECUTION_ATTEMPT_LIST_MAX_ITEMS,
      JOB_EXECUTION_ATTEMPT_LIST_DEFAULT_LIMIT
    ) ||
    !hasOptionalQueryParameter(operation.parameters, "cursor") ||
    !hasCursorTokenQuerySchemaRef(
      operation.parameters,
      "ExecutionAttemptListCursorToken"
    ) ||
    !hasExecutionAttemptListRequestSchema() ||
    !hasStandardJsonSuccessResponse(
      operation,
      "200",
      JOB_EXECUTION_ATTEMPT_LIST_RESPONSE_SCHEMA
    ) ||
    !hasSchemaIdConst(
      JOB_EXECUTION_ATTEMPT_LIST_RESPONSE_SCHEMA,
      JOB_EXECUTION_ATTEMPT_LIST_RESPONSE_SCHEMA_ID
    ) ||
    !hasClosedObjectSchema(
      JOB_EXECUTION_ATTEMPT_LIST_RESPONSE_SCHEMA,
      JOB_EXECUTION_ATTEMPT_LIST_RESPONSE_KEYS
    ) ||
    !hasPropertySchemaRef(
      JOB_EXECUTION_ATTEMPT_LIST_RESPONSE_SCHEMA,
      "job_ref",
      "JobRef"
    ) ||
    !hasArrayItemSchema(
      JOB_EXECUTION_ATTEMPT_LIST_RESPONSE_SCHEMA,
      "attempts",
      EXECUTION_ATTEMPT_LIST_ITEM_SCHEMA,
      JOB_EXECUTION_ATTEMPT_LIST_MAX_ITEMS
    ) ||
    !hasNullablePropertySchemaRef(
      JOB_EXECUTION_ATTEMPT_LIST_RESPONSE_SCHEMA,
      "next_cursor",
      "ExecutionAttemptListCursorToken"
    ) ||
    !hasExecutionAttemptItemSchema()
  ) {
    throw new Error(
      "API contract job-execution-attempt-list operation and schemas must keep the reviewed shapes."
    );
  }
  return admitPublicApiOperation(operation);
}

function getContractGetOperation(
  pathTemplate: string,
  operationName: string
): PublicApiOperation {
  let operation: PublicApiOperation;
  try {
    operation = requirePublicApiOperation(pathTemplate, "get");
  } catch {
    throw new Error(
      `API contract does not expose the ${operationName} GET operation.`
    );
  }
  readPublicOperationAuthorizationActions(
    operation,
    `API contract ${operationName} operation`
  );
  return operation;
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
    operation["x-nmr-max-request-body-bytes"] !== 0 ||
    !isPositiveInteger(operation["x-nmr-max-query-bytes"])
  ) {
    throw new Error(
      `API contract ${operationName} operation must be signed, bodyless, and query-bounded.`
    );
  }
}

function admitJobCreateContractOperation(): MutationApiContract<"POST"> {
  const operation = requirePublicApiOperation(JOB_CREATE_PATH_TEMPLATE, "post");
  readPublicOperationAuthorizationActions(
    operation,
    "API contract job-create operation"
  );
  if (
    !operationRequiresNmrHttpSignatures(operation) ||
    !hasRequiredContentDigestHeader(operation.parameters) ||
    operation["x-nmr-requires-content-digest"] !== true ||
    !isPositiveInteger(operation["x-nmr-max-request-body-bytes"]) ||
    operation["x-nmr-max-query-bytes"] !== 0 ||
    operation["x-nmr-request-schema-id"] !== JOB_CREATE_REQUEST_SCHEMA_ID ||
    operation["x-nmr-specification-schema-id"] !==
      JOB_SPECIFICATION_SCHEMA_ID ||
    operation["x-nmr-response-schema-id"] !== JOB_CREATE_RESPONSE_SCHEMA_ID
  ) {
    throw new Error(
      "API contract job-create operation must be signed, content-bearing, and budgeted."
    );
  }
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
    !hasPropertySchemaRef(
      JOB_CREATE_REQUEST_SCHEMA,
      "specification",
      JOB_SPECIFICATION_SCHEMA
    ) ||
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
      "submitter_ref",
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
  const admitted = admitPublicApiOperation(operation);
  return Object.freeze({
    contractOperation: admitted.operation,
    ...createMutationExecutionContract(
      "POST",
      JOB_CREATE_PATH_TEMPLATE,
      admitted,
      "Job-create",
      [200, 201]
    )
  });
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
  readPublicOperationAuthorizationActions(
    operation,
    "API contract Job-cancellation operation"
  );
  const admitted = admitPublicApiOperation(operation, source);
  if (
    !operationRequiresNmrHttpSignatures(operation, source) ||
    operation["x-nmr-route-name"] !== "job_cancellation" ||
    operation["x-nmr-request-schema-id"] !==
      JOB_CANCELLATION_REQUEST_SCHEMA_ID ||
    operation["x-nmr-response-schema-id"] !==
      JOB_CANCELLATION_RESPONSE_SCHEMA_ID ||
    operation["x-nmr-requires-content-digest"] !== false ||
    operation["x-nmr-max-request-body-bytes"] !== 0 ||
    operation["x-nmr-max-query-bytes"] !== 0 ||
    operation.requestBody !== undefined ||
    !Array.isArray(operation.parameters) ||
    operation.parameters.length !== 1 ||
    !hasRequiredPathParameterSchemaRef(
      operation.parameters,
      "job_ref",
      "JobRef"
    ) ||
    !hasStandardJsonSuccessResponse(
      operation,
      "200",
      JOB_CANCELLATION_RESPONSE_SCHEMA
    ) ||
    !isRecord(operation.responses) ||
    !hasOnlySuccessResponseStatuses(operation.responses, ["200"]) ||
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
    !hasJobCancellationResponseSchema(source)
  ) {
    throw new Error(
      "API contract Job-cancellation operation must remain an exact signed bodyless mutation."
    );
  }
  return createMutationExecutionContract(
    "PUT",
    JOB_CANCELLATION_PATH_TEMPLATE,
    admitted,
    "Job-cancellation",
    [200]
  );
}

const JOB_CANCELLATION_CONTRACT = createJobCancellationContract(
  PUBLIC_CONTRACT_SOURCE
);

export function createJobDeletionContract(
  source: PublicContractSource
): JobDeletionContract {
  const operation = source.getOperation(JOB_DELETION_PATH_TEMPLATE, "delete");
  if (operation === undefined) {
    throw new Error(
      "API contract Job-deletion operation must remain an exact signed bodyless mutation."
    );
  }
  readPublicOperationAuthorizationActions(
    operation,
    "API contract Job-deletion operation"
  );
  const admitted = admitPublicApiOperation(operation, source);
  const success = operation.responses !== undefined &&
    isRecord(operation.responses) &&
    isRecord(operation.responses["204"]) &&
    operation.responses["204"].content === undefined &&
    isRecord(operation.responses["204"].headers) &&
    hasStandardNoStoreHeaders(operation.responses["204"].headers);
  if (
    !operationRequiresNmrHttpSignatures(operation, source) ||
    operation["x-nmr-route-name"] !== "job_deletion" ||
    operation["x-nmr-requires-content-digest"] !== false ||
    operation["x-nmr-max-request-body-bytes"] !== 0 ||
    operation["x-nmr-max-query-bytes"] !== 0 ||
    operation.requestBody !== undefined ||
    operation["x-nmr-request-schema-id"] !== undefined ||
    operation["x-nmr-response-schema-id"] !== undefined ||
    !Array.isArray(operation.parameters) ||
    operation.parameters.length !== 1 ||
    !hasRequiredPathParameterSchemaRef(
      operation.parameters,
      "job_ref",
      "JobRef"
    ) ||
    !isRecord(operation.responses) ||
    !hasResponseEntries(operation.responses, ["204", "400", "401", "403"]) ||
    !hasOnlySuccessResponseStatuses(operation.responses, ["204"]) ||
    !success
  ) {
    throw new Error(
      "API contract Job-deletion operation must remain an exact signed bodyless 204 mutation."
    );
  }
  const admittedOperation = jsonApiOperation(
    "DELETE",
    JOB_DELETION_PATH_TEMPLATE,
    admitted
  );
  const { maxResponseBytes, ...noContentOperation } = admittedOperation;
  return Object.freeze({
    operation: Object.freeze({
      ...noContentOperation,
      success: Object.freeze({
        kind: "no-content" as const,
        httpStatus: 204 as const,
        cacheControl: "no-store" as const,
        maxResponseBytes
      })
    }),
    isDefinitiveRejectionStatus: (httpStatus: number) =>
      httpStatus === 400 || httpStatus === 401 || httpStatus === 403
  });
}

const JOB_DELETION_CONTRACT = createJobDeletionContract(PUBLIC_CONTRACT_SOURCE);

function admitJobDescriptionUpdateContractOperation(): MutationApiContract<"PATCH"> {
  const operation = requirePublicApiOperation(
    JOB_DESCRIPTION_UPDATE_PATH_TEMPLATE,
    "patch"
  );
  readPublicOperationAuthorizationActions(
    operation,
    "API contract Job-description update operation"
  );
  if (
    !operationRequiresNmrHttpSignatures(operation) ||
    operation["x-nmr-route-name"] !== "job_description_update" ||
    operation["x-nmr-request-schema-id"] !==
      JOB_DESCRIPTION_UPDATE_REQUEST_SCHEMA_ID ||
    operation["x-nmr-response-schema-id"] !==
      JOB_DESCRIPTION_UPDATE_RESPONSE_SCHEMA_ID ||
    operation["x-nmr-requires-content-digest"] !== true ||
    !isPositiveInteger(operation["x-nmr-max-request-body-bytes"]) ||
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
  const admitted = admitPublicApiOperation(operation);
  return Object.freeze({
    contractOperation: admitted.operation,
    ...createMutationExecutionContract(
      "PATCH",
      JOB_DESCRIPTION_UPDATE_PATH_TEMPLATE,
      admitted,
      "Job-description update",
      [200]
    )
  });
}

function admitJobStateUpdateContractOperation(): MutationApiContract<"PUT"> {
  const operation = requirePublicApiOperation(
    JOB_STATE_UPDATE_PATH_TEMPLATE,
    "put"
  );
  readPublicOperationAuthorizationActions(
    operation,
    "API contract Job-state update operation"
  );
  if (
    !operationRequiresNmrHttpSignatures(operation) ||
    operation["x-nmr-route-name"] !== "job_state_update" ||
    operation["x-nmr-request-schema-id"] !== JOB_STATE_UPDATE_REQUEST_SCHEMA_ID ||
    operation["x-nmr-response-schema-id"] !== JOB_STATE_UPDATE_RESPONSE_SCHEMA_ID ||
    operation["x-nmr-requires-content-digest"] !== true ||
    !isPositiveInteger(operation["x-nmr-max-request-body-bytes"]) ||
    operation["x-nmr-max-query-bytes"] !== 0 ||
    !hasRequiredContentDigestHeader(operation.parameters) ||
    !hasRequiredPathParameterSchemaRef(operation.parameters, "job_ref", "JobRef") ||
    !hasJsonRequestBodySchema(operation, JOB_STATE_UPDATE_REQUEST_SCHEMA) ||
    !hasStandardJsonSuccessResponse(operation, "200", JOB_STATE_UPDATE_RESPONSE_SCHEMA) ||
    !isRecord(operation.responses) ||
    !hasOnlySuccessResponseStatuses(operation.responses, ["200"]) ||
    !hasClosedObjectSchema(JOB_STATE_UPDATE_REQUEST_SCHEMA, JOB_STATE_UPDATE_REQUEST_KEYS) ||
    !hasPropertySchemaRef(JOB_STATE_UPDATE_REQUEST_SCHEMA, "state", "JobAdmissionState") ||
    !hasJobAdmissionStateSchema() ||
    !hasClosedObjectSchema(JOB_STATE_UPDATE_RESPONSE_SCHEMA, JOB_STATE_UPDATE_RESPONSE_KEYS) ||
    !hasSchemaIdConst(
      JOB_STATE_UPDATE_RESPONSE_SCHEMA,
      JOB_STATE_UPDATE_RESPONSE_SCHEMA_ID
    ) ||
    !hasPropertySchemaRef(JOB_STATE_UPDATE_RESPONSE_SCHEMA, "job", JOB_SNAPSHOT_SCHEMA) ||
    !hasJobSnapshotSchema()
  ) {
    throw new Error(
      "API contract Job-state update must remain one exact signed PUT."
    );
  }
  const admitted = admitPublicApiOperation(operation);
  return Object.freeze({
    contractOperation: admitted.operation,
    ...createMutationExecutionContract(
      "PUT",
      JOB_STATE_UPDATE_PATH_TEMPLATE,
      admitted,
      "Job-state update",
      [200]
    )
  });
}

function hasJobAdmissionStateSchema(): boolean {
  const schema = PUBLIC_CONTRACT_SOURCE.getSchema(JOB_ADMISSION_STATE_SCHEMA);
  return isRecord(schema) &&
    Array.isArray(schema.enum) &&
    hasSameStringSet(schema.enum, ["open", "closed"]);
}

type MutationOutcomeCertainty = Readonly<{
  rejectedStatuses: readonly number[];
}>;

function createMutationExecutionContract<Method extends "PATCH" | "POST" | "PUT">(
  method: Method,
  pathTemplate: string,
  admitted: AdmittedPublicApiOperation,
  operationName: string,
  committedStatuses: readonly number[]
): MutationExecutionContract<Method> {
  const certainty = requireMutationOutcomeCertainty(
    admitted.operation,
    operationName,
    committedStatuses
  );
  const rejectedStatuses = Object.freeze([...certainty.rejectedStatuses]);
  return Object.freeze({
    operation: Object.freeze(jsonApiOperation(method, pathTemplate, admitted)),
    isDefinitiveRejectionStatus: (httpStatus: number) =>
      rejectedStatuses.includes(httpStatus)
  });
}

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
      [...committedStatuses, ...certainty["rejected-statuses"]]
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

function admitJobListContractOperation(): AdmittedPublicApiOperation {
  const operation = getContractGetOperation(JOB_LIST_PATH_TEMPLATE, "job-list");
  if (
    !operationRequiresNmrHttpSignatures(operation) ||
    operation["x-nmr-requires-content-digest"] !== false ||
    operation["x-nmr-max-request-body-bytes"] !== 0 ||
    !isPositiveInteger(operation["x-nmr-max-query-bytes"])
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
  return admitPublicApiOperation(operation);
}

function admitJobReadContractOperation(): AdmittedPublicApiOperation {
  const operation = getContractGetOperation(JOB_READ_PATH_TEMPLATE, "job-read");
  if (
    operation["x-nmr-route-name"] !== "job_read" ||
    operation["x-nmr-request-schema-id"] !== JOB_READ_REQUEST_SCHEMA_ID ||
    operation["x-nmr-response-schema-id"] !== JOB_READ_RESPONSE_SCHEMA_ID ||
    !operationRequiresNmrHttpSignatures(operation) ||
    operation["x-nmr-requires-content-digest"] !== false ||
    operation["x-nmr-max-request-body-bytes"] !== 0 ||
    operation["x-nmr-max-query-bytes"] !== 0 ||
    !Array.isArray(operation.parameters) ||
    operation.parameters.length !== 1 ||
    !hasRequiredPathParameterSchemaRef(
      operation.parameters,
      "job_ref",
      "JobRef"
    ) ||
    !hasClosedObjectSchema(JOB_READ_REQUEST_SCHEMA, JOB_READ_REQUEST_KEYS) ||
    !hasPropertySchemaRef(
      JOB_READ_REQUEST_SCHEMA,
      "job_ref",
      "JobRef"
    ) ||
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
    !hasPropertySchemaRef(
      JOB_READ_RESPONSE_SCHEMA,
      "job",
      JOB_SNAPSHOT_SCHEMA
    ) ||
    operation["x-nmr-specification-schema-id"] !==
      JOB_SPECIFICATION_SCHEMA_ID ||
    !hasPropertySchemaRef(
      JOB_READ_RESPONSE_SCHEMA,
      "specification",
      JOB_SPECIFICATION_SCHEMA
    ) ||
    !hasJobSnapshotSchema()
  ) {
    throw new Error(
      "API contract job-read operation and schema must keep the reviewed shape."
    );
  }
  return admitPublicApiOperation(operation);
}

function getProjectListContractOperation(): PublicApiOperation {
  return PROJECT_LIST_CONTRACT_OPERATION.operation;
}

function getAnalysisKindListContractOperation(): PublicApiOperation {
  return ANALYSIS_KIND_LIST_CONTRACT_OPERATION.operation;
}

function getAnalysisProviderListContractOperation(): PublicApiOperation {
  return ANALYSIS_PROVIDER_LIST_CONTRACT_OPERATION.operation;
}

function getJobAnalysisResultListContractOperation(): PublicApiOperation {
  return JOB_ANALYSIS_RESULT_LIST_CONTRACT_OPERATION.operation;
}

function getJobExecutionAttemptListContractOperation(): PublicApiOperation {
  return JOB_EXECUTION_ATTEMPT_LIST_CONTRACT_OPERATION.operation;
}

function getJobAnalysisResultReadContractOperation(): PublicApiOperation {
  return JOB_ANALYSIS_RESULT_READ_CONTRACT_OPERATION.operation;
}

function getJobCreateContractOperation(): PublicApiOperation {
  return JOB_CREATE_CONTRACT.contractOperation;
}

function getJobDescriptionUpdateContractOperation(): PublicApiOperation {
  return JOB_DESCRIPTION_UPDATE_CONTRACT.contractOperation;
}

function getJobStateUpdateContractOperation(): PublicApiOperation {
  return JOB_STATE_UPDATE_CONTRACT.contractOperation;
}

function getJobProviderSelectionUpdateContractOperation(): PublicApiOperation {
  return JOB_PROVIDER_SELECTION_UPDATE_CONTRACT.contractOperation;
}

function getJobListContractOperation(): PublicApiOperation {
  return JOB_LIST_CONTRACT_OPERATION.operation;
}

function getJobReadContractOperation(): PublicApiOperation {
  return JOB_READ_CONTRACT_OPERATION.operation;
}

export function buildJobCancellationPath(jobRef: JobRef): `/${string}` {
  const validatedJobRef = requireJobRef("Job reference", jobRef);
  return JOB_CANCELLATION_PATH_TEMPLATE.replace(
    "{job_ref}",
    validatedJobRef
  ) as `/${string}`;
}

export function buildJobDeletionPath(jobRef: JobRef): `/${string}` {
  const validatedJobRef = requireJobRef("Job reference", jobRef);
  return JOB_DELETION_PATH_TEMPLATE.replace(
    "{job_ref}",
    validatedJobRef
  ) as `/${string}`;
}

export type JobDeletionPath = { jobRef: JobRef };

export function parseJobDeletionRequestUrl(url: string): JobDeletionPath {
  const parsed = new URL(url);
  const jobRef = parseLiteralPathParameter(
    parsed.pathname,
    JOB_DELETION_PATH_TEMPLATE,
    "{job_ref}",
    isJobRef
  );
  const canonicalPath = jobRef === undefined
    ? undefined
    : JOB_DELETION_PATH_TEMPLATE.replace("{job_ref}", jobRef);
  if (
    parsed.search !== "" ||
    parsed.hash !== "" ||
    jobRef === undefined ||
    parsed.pathname !== canonicalPath
  ) {
    throw new Error(
      "Signed Job-deletion request must target its exact contract route."
    );
  }
  return { jobRef };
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

export type JobProviderSelectionReadPath = { jobRef: JobRef };
export type JobProviderSelectionUpdatePath = { jobRef: JobRef };

export function buildJobProviderSelectionReadPath(
  input: JobProviderSelectionReadPath
): `/${string}` {
  return buildJobProviderSelectionPath(input, "read");
}

export function buildJobProviderSelectionUpdatePath(
  input: JobProviderSelectionUpdatePath
): `/${string}` {
  return buildJobProviderSelectionPath(input, "update");
}

function buildJobProviderSelectionPath(
  input: { jobRef: JobRef },
  operation: "read" | "update"
): `/${string}` {
  return JOB_PROVIDER_SELECTION_PATH_TEMPLATE.replace(
    "{job_ref}",
    requireJobRef(`Job-provider-selection ${operation}`, input.jobRef)
  ) as `/${string}`;
}

export function parseJobProviderSelectionReadRequestUrl(
  url: string
): JobProviderSelectionReadPath {
  return parseJobProviderSelectionRequestUrl(url);
}

export function parseJobProviderSelectionUpdateRequestUrl(
  url: string
): JobProviderSelectionUpdatePath {
  return parseJobProviderSelectionRequestUrl(url);
}

function parseJobProviderSelectionRequestUrl(
  url: string
): { jobRef: JobRef } {
  const parsed = new URL(url);
  const jobRef = parseLiteralPathParameter(
    parsed.pathname,
    JOB_PROVIDER_SELECTION_PATH_TEMPLATE,
    "{job_ref}",
    isJobRef
  );
  if (jobRef === undefined || parsed.search !== "" || parsed.hash !== "") {
    throw new Error(
      "Signed Job-provider-selection request must target its exact contract route."
    );
  }
  return { jobRef };
}

export type JobProviderSelectionUpdateRequestBody = Readonly<{
  providerRefs: readonly ProviderRef[];
}>;

export function buildJobProviderSelectionUpdateBody(
  body: JobProviderSelectionUpdateRequestBody
): string {
  const providerRefs = canonicalJobProviderSelection(body.providerRefs);
  const bodyText = JSON.stringify({ provider_refs: providerRefs });
  requireJobProviderSelectionBodyBudget(bodyText, "Unsigned");
  return bodyText;
}

export function parseJobProviderSelectionUpdateBody(
  bodyText: string
): JobProviderSelectionUpdateRequestBody {
  requireJobProviderSelectionBodyBudget(bodyText, "Signed");
  const value = parseJsonWithUniqueObjectNames(bodyText);
  if (
    !isRecord(value) ||
    !hasSameStringSet(
      Object.keys(value),
      JOB_PROVIDER_SELECTION_UPDATE_REQUEST_KEYS
    ) ||
    !Array.isArray(value.provider_refs)
  ) {
    throw new Error(
      "Signed Job-provider-selection update body must match its request schema."
    );
  }
  const providerRefs = canonicalJobProviderSelection(value.provider_refs);
  if (!value.provider_refs.every((item, index) => item === providerRefs[index])) {
    throw new Error(
      "Signed Job-provider-selection update body must use sorted provider refs."
    );
  }
  return Object.freeze({ providerRefs });
}

export function canonicalJobProviderSelection(
  values: readonly unknown[]
): readonly ProviderRef[] {
  if (values.length > JOB_PROVIDER_SELECTION_MAX_ITEMS) {
    throw new Error("Job-provider selection exceeds the API contract limit.");
  }
  const refs: ProviderRef[] = [];
  const seen = new Set<ProviderRef>();
  for (const value of values) {
    if (!isProviderRef(value) || seen.has(value)) {
      throw new Error(
        "Job-provider selection must contain unique valid provider refs."
      );
    }
    seen.add(value);
    refs.push(value);
  }
  return Object.freeze(refs.sort());
}

function requireJobProviderSelectionBodyBudget(
  bodyText: string,
  source: "Signed" | "Unsigned"
): void {
  const maxBodyBytes = getJobProviderSelectionUpdateContractOperation()[
    "x-nmr-max-request-body-bytes"
  ];
  if (!isPositiveInteger(maxBodyBytes) || utf8ByteLength(bodyText) > maxBodyBytes) {
    throw new Error(
      `${source} Job-provider-selection update body exceeds its contract budget.`
    );
  }
}

export type JobDescriptionUpdatePath = { jobRef: JobRef };

export type JobStateUpdatePath = { jobRef: JobRef };
export type JobStateUpdateRequestBody = Readonly<{ state: JobAdmissionState }>;

export function buildJobStateUpdatePath(
  path: JobStateUpdatePath
): `/${string}` {
  getJobStateUpdateContractOperation();
  return JOB_STATE_UPDATE_PATH_TEMPLATE.replace(
    "{job_ref}",
    requireJobRef("Job reference", path.jobRef)
  ) as `/${string}`;
}

export function parseJobStateUpdateRequestUrl(
  url: string
): JobStateUpdatePath {
  getJobStateUpdateContractOperation();
  const parsed = new URL(url);
  const jobRef = parseLiteralPathParameter(
    parsed.pathname,
    JOB_STATE_UPDATE_PATH_TEMPLATE,
    "{job_ref}",
    isJobRef
  );
  if (
    parsed.search !== "" ||
    parsed.hash !== "" ||
    jobRef === undefined ||
    parsed.pathname !== JOB_STATE_UPDATE_PATH_TEMPLATE.replace("{job_ref}", jobRef)
  ) {
    throw new Error(
      "Signed Job-state update must contain valid literal Job path scope."
    );
  }
  return { jobRef };
}

export function buildJobStateUpdateBody(
  body: JobStateUpdateRequestBody
): string {
  if (!isJobAdmissionState(body.state)) {
    throw new Error("Job-state update requires open or closed.");
  }
  return JSON.stringify({ state: body.state });
}

export function parseJobStateUpdateBody(
  bodyText: string
): JobStateUpdateRequestBody {
  const maxBodyBytes = getJobStateUpdateContractOperation()[
    "x-nmr-max-request-body-bytes"
  ];
  if (!isPositiveInteger(maxBodyBytes) || utf8ByteLength(bodyText) > maxBodyBytes) {
    throw new Error("Signed Job-state update body exceeds its contract budget.");
  }
  const value = parseJsonWithUniqueObjectNames(bodyText);
  if (
    !isRecord(value) ||
    !hasSameStringSet(Object.keys(value), JOB_STATE_UPDATE_REQUEST_KEYS) ||
    !isJobAdmissionState(value.state)
  ) {
    throw new Error(
      "Signed Job-state update body must match JobStateUpdateRequestV1."
    );
  }
  return Object.freeze({ state: value.state });
}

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
  const bodyText = JSON.stringify({ description: body.description });
  const maxBodyBytes = operation["x-nmr-max-request-body-bytes"];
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
  const maxBodyBytes = operation["x-nmr-max-request-body-bytes"];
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
  operationRef: OperationRef;
  projectRef: ProjectRef;
  analysisKindRef: AnalysisKindRef;
  description: JobDescription;
  specification: JobSpecification;
};

export function buildJobCreatePath(): `/${string}` {
  getJobCreateContractOperation();
  return JOB_CREATE_PATH_TEMPLATE as `/${string}`;
}

export function buildJobCreateBody(body: JobCreateRequestBody): string {
  const operation = getJobCreateContractOperation();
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
  const specification = requireJobCreateSpecification(body.specification);
  const bodyText = JSON.stringify({
    operation_ref: body.operationRef,
    project_ref: body.projectRef,
    analysis_kind_ref: body.analysisKindRef,
    description: body.description,
    specification
  });
  assertJobCreateBodyBudget(operation, bodyText);
  return bodyText;
}

export function parseJobCreateBody(bodyText: string): JobCreateRequestBody {
  const operation = getJobCreateContractOperation();
  assertJobCreateBodyBudget(operation, bodyText);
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
    !isOperationRef(value.operation_ref) ||
    !isProjectRef(value.project_ref) ||
    !isAnalysisKindRef(value.analysis_kind_ref) ||
    !isJobDescription(value.description) ||
    !isJobSpecification(value.specification)
  ) {
    throw new Error("Signed Job-create request body must match JobCreateRequestV1.");
  }
  return {
    operationRef: value.operation_ref,
    projectRef: value.project_ref,
    analysisKindRef: value.analysis_kind_ref,
    description: value.description,
    specification: value.specification
  };
}

function assertJobCreateBodyBudget(
  operation: PublicApiOperation,
  bodyText: string
): void {
  const maxBodyBytes = operation["x-nmr-max-request-body-bytes"];
  if (!isPositiveInteger(maxBodyBytes)) {
    throw new Error("API contract job-create operation must have a body budget.");
  }
  if (utf8ByteLength(bodyText) > maxBodyBytes) {
    throw new RequestInputError({ code: "job-create-body-too-large" });
  }
}

export function requireJobCreateSpecification(value: unknown): JobSpecification {
  const reason = jobSpecificationErrorKind(value);
  if (reason !== null) {
    throw new RequestInputError({
      code: "job-create-specification-invalid",
      reason
    });
  }
  return value as JobSpecification;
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

export type AnalysisProviderListQuery = {
  projectRef: ProjectRef;
  analysisKindRef: AnalysisKindRef;
  limit?: number;
  cursor?: AnalysisProviderListCursorToken;
};

export function buildAnalysisProviderListPath(
  query: AnalysisProviderListQuery
): `/${string}` {
  return buildOptionalListQueryPath(
    ANALYSIS_PROVIDER_LIST_PATH_TEMPLATE,
    getAnalysisProviderListContractOperation(),
    analysisProviderScopeQueryParts(query),
    query,
    isAnalysisProviderListCursorToken,
    "Analysis-provider-list"
  );
}

function analysisProviderScopeQueryParts(
  query: AnalysisProviderListQuery
): string[] {
  if (!isProjectRef(query.projectRef) || !isAnalysisKindRef(query.analysisKindRef)) {
    throw new Error(
      "Project and analysis-kind references are required for provider discovery."
    );
  }
  return [
    `project_ref=${encodeQueryComponent(query.projectRef)}`,
    `analysis_kind_ref=${encodeQueryComponent(query.analysisKindRef)}`
  ];
}

export function parseAnalysisProviderListRequestUrl(url: string): {
  projectRef: ProjectRef;
  analysisKindRef: AnalysisKindRef;
  limit: number;
  cursor?: AnalysisProviderListCursorToken;
} {
  const parsed = parseAnalysisProviderListRequest(url);
  const projectRef = requireSingleQueryValue(parsed.url, "project_ref", isProjectRef);
  const analysisKindRef = requireSingleQueryValue(
    parsed.url,
    "analysis_kind_ref",
    isAnalysisKindRef
  );
  return { projectRef, analysisKindRef, ...parsed.pagination };
}

function parseAnalysisProviderListRequest(url: string) {
  return parseListRequestUrl(url, {
    expectedPath: ANALYSIS_PROVIDER_LIST_PATH_TEMPLATE,
    operation: getAnalysisProviderListContractOperation(),
    allowedNames: ["project_ref", "analysis_kind_ref", "limit", "cursor"],
    defaultLimit: ANALYSIS_PROVIDER_LIST_DEFAULT_LIMIT,
    maxItems: ANALYSIS_PROVIDER_LIST_MAX_ITEMS,
    isCursor: isAnalysisProviderListCursorToken,
    label: "Analysis-provider-list"
  });
}

function requireSingleQueryValue<Value extends string>(
  url: URL,
  name: string,
  accepts: (value: unknown) => value is Value
): Value {
  const values = url.searchParams.getAll(name);
  if (values.length !== 1 || !accepts(values[0])) {
    throw new Error(
      "Signed provider discovery must contain valid Project and analysis-kind references."
    );
  }
  return values[0];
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

export type JobExecutionAttemptListQuery = {
  jobRef: JobRef;
  limit?: number;
  cursor?: ExecutionAttemptListCursorToken;
};

export function buildJobExecutionAttemptListPath(
  query: JobExecutionAttemptListQuery
): `/${string}` {
  const operation = getJobExecutionAttemptListContractOperation();
  const jobRef = requireJobRef("Job reference", query.jobRef);
  const path = JOB_EXECUTION_ATTEMPT_LIST_PATH_TEMPLATE.replace(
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
    isExecutionAttemptListCursorToken,
    "Job-execution-attempt-list"
  );
}

export type ParsedJobExecutionAttemptListRequest = Readonly<{
  jobRef: JobRef;
  limit: number;
  cursor?: ExecutionAttemptListCursorToken;
}>;

export function parseJobExecutionAttemptListRequestUrl(
  url: string
): ParsedJobExecutionAttemptListRequest {
  const operation = getJobExecutionAttemptListContractOperation();
  const parsedUrl = new URL(url);
  const jobRef = parseLiteralPathParameter(
    parsedUrl.pathname,
    JOB_EXECUTION_ATTEMPT_LIST_PATH_TEMPLATE,
    "{job_ref}",
    isJobRef
  );
  if (jobRef === undefined) {
    throw new Error(
      "Signed Job-execution-attempt-list request must contain one valid literal job_ref path scope."
    );
  }
  const parsed = parseListRequestUrl(url, {
    expectedPath: parsedUrl.pathname,
    operation,
    allowedNames: ["limit", "cursor"],
    defaultLimit: JOB_EXECUTION_ATTEMPT_LIST_DEFAULT_LIMIT,
    maxItems: JOB_EXECUTION_ATTEMPT_LIST_MAX_ITEMS,
    isCursor: isExecutionAttemptListCursorToken,
    label: "Job-execution-attempt-list"
  });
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
  return isPublicSchemaReferenceTo(
    getQueryParameterSchema(parameters, name),
    schemaName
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
      isPublicSchemaReferenceTo(parameter.schema, schemaName)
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
  return isPublicSchemaReferenceTo(
    getQueryParameterSchema(parameters, "cursor"),
    schemaName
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
  const maximum = PUBLIC_CONTRACT_SOURCE.getSchema(
    "AnalysisResultByteLength"
  )?.maximum;
  if (!isPositiveInteger(maximum)) {
    throw new Error(
      "API contract AnalysisResultByteLength must publish a positive maximum."
    );
  }
  return maximum;
}

function hasJsonRequestBodySchema(
  operation: Record<string, unknown>,
  schemaName: string
): boolean {
  const requestBody = operation.requestBody;
  if (!isRecord(requestBody) || requestBody.required !== true) {
    return false;
  }
  return hasJsonContentSchemaReferenceTo(requestBody, schemaName);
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

function hasAuthenticationVerificationResponses(
  operation: PublicApiOperation
): boolean {
  const responses = operation.responses;
  if (
    !isRecord(responses) ||
    !hasOnlySuccessResponseStatuses(responses, ["204"]) ||
    !hasResponseEntries(responses, ["204", "401"])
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
  if (!hasStandardNoStoreHeaders(success.headers)) {
    return false;
  }
  return true;
}

function hasJobCancellationResponseSchema(
  source: PublicContractSource = PUBLIC_CONTRACT_SOURCE
): boolean {
  return hasPropertySchemaRef(
    JOB_CANCELLATION_RESPONSE_SCHEMA,
    "job",
    JOB_SNAPSHOT_SCHEMA,
    source
  ) && hasJobSnapshotSchema(source);
}

function hasOnlyAuthenticationVerificationExtensions(
  operation: PublicApiOperation
): boolean {
  return Object.keys(operation)
    .filter((name) => name.startsWith("x-nmr-"))
    .every((name) => AUTHENTICATION_VERIFICATION_EXTENSIONS.has(name));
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

function hasClosedObjectSchemaWithOptionalProperties(
  name: string,
  requiredKeys: readonly string[],
  propertyKeys: readonly string[]
): boolean {
  const schema = PUBLIC_CONTRACT_SOURCE.getSchema(name);
  return schema?.type === "object" &&
    schema.additionalProperties === false &&
    hasSameStringSet(schema.required, requiredKeys) &&
    isRecord(schema.properties) &&
    hasSameStringSet(Object.keys(schema.properties), propertyKeys);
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
    isPublicSchemaReferenceTo(jobs.items, JOB_SNAPSHOT_SCHEMA)
  );
}

function hasJobSnapshotSchema(
  source: PublicContractSource = PUBLIC_CONTRACT_SOURCE
): boolean {
  const properties = source.getSchema(JOB_SNAPSHOT_SCHEMA)?.properties;
  if (
    !hasClosedObjectSchema(JOB_SNAPSHOT_SCHEMA, JOB_SNAPSHOT_KEYS, source) ||
    !isRecord(properties)
  ) {
    return false;
  }
  const state = properties.state;
  return (
    hasAnalysisKindRefSchemaContract(source) &&
    hasJobRefSchemaContract(source) &&
    hasOperationRefSchemaContract(source) &&
    hasPrincipalRefSchemaContract(source) &&
    hasProjectRefSchemaContract(source) &&
    hasFingerprintSchemaContract(source) &&
    hasPropertySchemaRef(
      JOB_SNAPSHOT_SCHEMA,
      "submitter_ref",
      "PrincipalRef",
      source
    ) &&
    hasPropertySchemaRef(
      JOB_SNAPSHOT_SCHEMA,
      "analysis_kind_ref",
      "AnalysisKindRef",
      source
    ) &&
    hasPropertySchemaRef(
      JOB_SNAPSHOT_SCHEMA,
      "created_at",
      "PublicDateTime",
      source
    ) &&
    hasPropertySchemaRef(
      JOB_SNAPSHOT_SCHEMA,
      "description",
      "JobDescription",
      source
    ) &&
    hasPropertySchemaRef(JOB_SNAPSHOT_SCHEMA, "job_ref", "JobRef", source) &&
    hasPropertySchemaRef(
      JOB_SNAPSHOT_SCHEMA,
      "operation_ref",
      "OperationRef",
      source
    ) &&
    hasPropertySchemaRef(
      JOB_SNAPSHOT_SCHEMA,
      "project_ref",
      "ProjectRef",
      source
    ) &&
    hasPropertySchemaRef(
      JOB_SNAPSHOT_SCHEMA,
      "request_fingerprint",
      "Fingerprint",
      source
    ) &&
    hasPropertySchemaRef(
      JOB_SNAPSHOT_SCHEMA,
      "specification_fingerprint",
      "Fingerprint",
      source
    ) &&
    isRecord(state) &&
    state.type === "string" &&
    hasSameStringSet(state.enum, ["open", "closed", "cancelled"])
  );
}

function hasJobRefSchemaContract(
  source: PublicContractSource = PUBLIC_CONTRACT_SOURCE
): boolean {
  return hasStringSchemaContract("JobRef", "bounded", source);
}

function hasProjectRefSchemaContract(
  source: PublicContractSource = PUBLIC_CONTRACT_SOURCE
): boolean {
  return hasStringSchemaContract("ProjectRef", "bounded", source);
}

function hasOperationRefSchemaContract(
  source: PublicContractSource = PUBLIC_CONTRACT_SOURCE
): boolean {
  return hasStringSchemaContract("OperationRef", "bounded", source);
}

function hasPrincipalRefSchemaContract(
  source: PublicContractSource = PUBLIC_CONTRACT_SOURCE
): boolean {
  return hasStringSchemaContract("PrincipalRef", "bounded", source);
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

function requireJobProviderSelectionMaxItems(): number {
  const schema = PUBLIC_CONTRACT_SOURCE.getSchema(JOB_PROVIDER_SELECTION_SCHEMA);
  const maxItems = schema?.maxItems;
  if (
    schema?.type !== "array" ||
    schema.uniqueItems !== true ||
    !isPositiveInteger(maxItems) ||
    !isPublicSchemaReferenceTo(schema.items, "ProviderRef")
  ) {
    throw new Error(
      "API contract Job-provider selection must remain a bounded unique ProviderRef array."
    );
  }
  return maxItems;
}

function hasAnalysisKindRefSchemaContract(
  source: PublicContractSource = PUBLIC_CONTRACT_SOURCE
): boolean {
  return hasStringSchemaContract("AnalysisKindRef", "bounded", source);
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
    isPublicSchemaReferenceTo(value.items, itemSchemaName)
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
  return isPublicSchemaReferenceTo(property, propertySchemaName);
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
  return (
    property.oneOf.length === 2 &&
    property.oneOf.some(
      (candidate) => isPublicSchemaReferenceTo(candidate, propertySchemaName)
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
      "execution_attempt_ref",
      "ExecutionAttemptRef"
    ) &&
    hasPropertySchemaRef(
      ANALYSIS_RESULT_LIST_ITEM_SCHEMA,
      "provider_ref",
      "ProviderRef"
    ) &&
    hasPropertySchemaRef(
      ANALYSIS_RESULT_LIST_ITEM_SCHEMA,
      "result_schema_id",
      "ResultSchemaId"
    ) &&
    hasPropertySchemaRef(
      ANALYSIS_RESULT_LIST_ITEM_SCHEMA,
      "result_fingerprint",
      "Fingerprint"
    ) &&
    hasPropertySchemaRef(
      ANALYSIS_RESULT_LIST_ITEM_SCHEMA,
      "result_byte_length",
      "AnalysisResultByteLength"
    ) &&
    hasPropertySchemaRef(
      ANALYSIS_RESULT_LIST_ITEM_SCHEMA,
      "created_at",
      "PublicDateTime"
    )
  );
}

function hasExecutionAttemptListRequestSchema(): boolean {
  return hasClosedObjectSchemaWithOptionalProperties(
    JOB_EXECUTION_ATTEMPT_LIST_REQUEST_SCHEMA,
    ["job_ref"],
    ["job_ref", "limit", "cursor"]
  ) && hasPropertySchemaRef(
    JOB_EXECUTION_ATTEMPT_LIST_REQUEST_SCHEMA,
    "job_ref",
    "JobRef"
  ) && hasIntegerPropertyBounds(
    JOB_EXECUTION_ATTEMPT_LIST_REQUEST_SCHEMA,
    "limit",
    1,
    JOB_EXECUTION_ATTEMPT_LIST_MAX_ITEMS,
    JOB_EXECUTION_ATTEMPT_LIST_DEFAULT_LIMIT
  ) && hasPropertySchemaRef(
    JOB_EXECUTION_ATTEMPT_LIST_REQUEST_SCHEMA,
    "cursor",
    "ExecutionAttemptListCursorToken"
  );
}

function hasExecutionAttemptItemSchema(): boolean {
  const state = getPropertySchema(EXECUTION_ATTEMPT_LIST_ITEM_SCHEMA, "state");
  return hasClosedObjectSchemaWithOptionalProperties(
    EXECUTION_ATTEMPT_LIST_ITEM_SCHEMA,
    EXECUTION_ATTEMPT_LIST_ITEM_REQUIRED_KEYS,
    EXECUTION_ATTEMPT_LIST_ITEM_KEYS
  ) && hasPropertySchemaRef(
    EXECUTION_ATTEMPT_LIST_ITEM_SCHEMA,
    "execution_attempt_ref",
    "ExecutionAttemptRef"
  ) && hasPropertySchemaRef(
    EXECUTION_ATTEMPT_LIST_ITEM_SCHEMA,
    "provider_ref",
    "ProviderRef"
  ) && isRecord(state) && state.type === "string" &&
    hasSameStringSet(state.enum, [
      "in_progress",
      "succeeded",
      "failed",
      "expired"
    ]) &&
    hasPropertySchemaRef(
      EXECUTION_ATTEMPT_LIST_ITEM_SCHEMA,
      "started_at",
      "PublicDateTime"
    ) && hasPropertySchemaRef(
      EXECUTION_ATTEMPT_LIST_ITEM_SCHEMA,
      "updated_at",
      "PublicDateTime"
    ) && hasNullablePropertySchemaRef(
      EXECUTION_ATTEMPT_LIST_ITEM_SCHEMA,
      "provider_condition",
      PROVIDER_EXECUTION_CONDITION_SCHEMA
    ) && hasPropertySchemaRef(
      EXECUTION_ATTEMPT_LIST_ITEM_SCHEMA,
      "provider_failure",
      PROVIDER_EXECUTION_FAILURE_SCHEMA
    ) && hasExecutionAttemptNestedSchemas() &&
    hasExecutionAttemptCrossFieldRules();
}

function hasExecutionAttemptNestedSchemas(): boolean {
  // Admission owns schema composition; the wire decoder reads scalar instance
  // constraints from these referenced mounted schemas instead of mirroring them.
  return hasClosedObjectSchema(
    PROVIDER_EXECUTION_CONDITION_SCHEMA,
    PROVIDER_EXECUTION_CONDITION_KEYS
  ) && hasPropertySchemaRef(
    PROVIDER_EXECUTION_CONDITION_SCHEMA,
    "code",
    "ExecutionAttemptConditionCode"
  ) && hasPropertySchemaRef(
    PROVIDER_EXECUTION_CONDITION_SCHEMA,
    "observed_at",
    "PublicDateTime"
  ) && hasClosedObjectSchema(
    PROVIDER_EXECUTION_FAILURE_SCHEMA,
    PROVIDER_EXECUTION_FAILURE_KEYS
  ) && hasPropertySchemaRef(
    PROVIDER_EXECUTION_FAILURE_SCHEMA,
    "code",
    "ExecutionAttemptFailureCode"
  ) && hasPropertySchemaRef(
    PROVIDER_EXECUTION_FAILURE_SCHEMA,
    "message",
    "ExecutionAttemptFailureMessage"
  );
}

function hasExecutionAttemptCrossFieldRules(): boolean {
  const schema = PUBLIC_CONTRACT_SOURCE.getSchema(
    EXECUTION_ATTEMPT_LIST_ITEM_SCHEMA
  );
  const terminalRule = Array.isArray(schema?.allOf) && schema.allOf.length === 1
    ? schema.allOf[0]
    : undefined;
  const stateRules = Array.isArray(schema?.oneOf) ? schema.oneOf : [];
  return hasTerminalAttemptConditionRule(terminalRule) &&
    stateRules.length === 2 &&
    stateRules.some(hasFailedAttemptRule) &&
    stateRules.some(hasNonFailedAttemptRule);
}

function hasTerminalAttemptConditionRule(value: unknown): boolean {
  if (!isRecord(value) || !hasExactKeys(value, ["if", "then"]) ||
      !isRecord(value.if) || !hasExactKeys(value.if, ["properties"]) ||
      !isRecord(value.then) || !hasExactKeys(value.then, ["properties"])) {
    return false;
  }
  const ifProperties = value.if.properties;
  const thenProperties = value.then.properties;
  const state = isRecord(ifProperties) ? ifProperties.state : undefined;
  const condition = isRecord(thenProperties)
    ? thenProperties.provider_condition
    : undefined;
  return isRecord(ifProperties) && hasExactKeys(ifProperties, ["state"]) &&
    isRecord(thenProperties) &&
    hasExactKeys(thenProperties, ["provider_condition"]) &&
    isRecord(state) && hasExactKeys(state, ["not"]) &&
    isRecord(state.not) && hasExactKeys(state.not, ["enum"]) &&
    hasSameStringSet(state.not.enum, ["in_progress"]) &&
    isRecord(condition) && hasExactKeys(condition, ["type"]) &&
    condition.type === "null";
}

function hasFailedAttemptRule(value: unknown): boolean {
  if (!isRecord(value) || !hasExactKeys(value, ["properties", "required"]) ||
      !isRecord(value.properties) ||
      !hasExactKeys(value.properties, ["state"])) return false;
  const state = value.properties.state;
  return isRecord(state) && hasExactKeys(state, ["const"]) &&
    state.const === "failed" &&
    hasSameStringSet(value.required, ["provider_failure"]);
}

function hasNonFailedAttemptRule(value: unknown): boolean {
  if (!isRecord(value) || !hasExactKeys(value, ["not", "properties"]) ||
      !isRecord(value.not) || !hasExactKeys(value.not, ["required"]) ||
      !isRecord(value.properties) ||
      !hasExactKeys(value.properties, ["state"])) return false;
  const state = value.properties.state;
  return hasSameStringSet(value.not.required, ["provider_failure"]) &&
    isRecord(state) && hasExactKeys(state, ["enum"]) &&
    hasSameStringSet(state.enum, ["in_progress", "succeeded", "expired"]);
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
      "execution_attempt_ref",
      "ExecutionAttemptRef"
    ) &&
    hasPropertySchemaRef(
      JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA,
      "provider_ref",
      "ProviderRef"
    ) &&
    hasPropertySchemaRef(
      JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA,
      "result_schema_id",
      "ResultSchemaId"
    ) &&
    hasPropertySchemaRef(
      JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA,
      "result_fingerprint",
      "Fingerprint"
    ) &&
    hasPropertySchemaRef(
      JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA,
      "result_byte_length",
      "AnalysisResultByteLength"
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
const ANALYSIS_PROVIDER_LIST_CONTRACT_OPERATION =
  admitAnalysisProviderListContractOperation();
const JOB_PROVIDER_SELECTION_READ_CONTRACT_OPERATION =
  admitJobProviderSelectionReadContractOperation();
const JOB_PROVIDER_SELECTION_UPDATE_CONTRACT =
  admitJobProviderSelectionUpdateContractOperation();
const JOB_ANALYSIS_RESULT_LIST_CONTRACT_OPERATION =
  admitJobAnalysisResultListContractOperation();
const JOB_EXECUTION_ATTEMPT_LIST_CONTRACT_OPERATION =
  admitJobExecutionAttemptListContractOperation();
const JOB_ANALYSIS_RESULT_READ_CONTRACT_OPERATION =
  admitJobAnalysisResultReadContractOperation();
const JOB_CREATE_CONTRACT = admitJobCreateContractOperation();
const JOB_DESCRIPTION_UPDATE_CONTRACT =
  admitJobDescriptionUpdateContractOperation();
const JOB_STATE_UPDATE_CONTRACT = admitJobStateUpdateContractOperation();
const JOB_LIST_CONTRACT_OPERATION = admitJobListContractOperation();
const JOB_READ_CONTRACT_OPERATION = admitJobReadContractOperation();
