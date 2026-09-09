/** Admits shared transport limits and response contracts from the public API snapshot; each operation retains its own effect policy. */
import { hasExactKeys, isRecord } from "../protocol/object-shape";
import { createOperationProblemResponseContract, type ProblemResponseContract } from "./problem-response";
import { createNmrApiTopologyResponseContract, type NmrApiTopologyResponseContract } from "./nmr-api-topology-header";
import { PUBLIC_CONTRACT_SOURCE, type PublicApiOperation, type PublicContractSource } from "./public-contract-source";

export type ApiOperation<Method extends "DELETE" | "GET" | "PATCH" | "POST" | "PUT"> = Readonly<{
  method: Method;
  pathTemplate: string;
  requestBody: "none" | "json";
  maxResponseBytes: number;
  topologyResponse: NmrApiTopologyResponseContract;
  problemResponse: ProblemResponseContract;
}>;

export type AdmittedPublicApiOperation = Readonly<{
  operation: PublicApiOperation;
  topologyResponse: NmrApiTopologyResponseContract;
  problemResponse: ProblemResponseContract;
}>;

export type MutationExecutionContract<Method extends "DELETE" | "PATCH" | "POST" | "PUT"> = Readonly<{
  operation: ApiOperation<Method>;
  isDefinitiveRejectionStatus: (httpStatus: number) => boolean;
}>;

export function jsonApiOperation<Method extends "DELETE" | "GET" | "PATCH" | "POST" | "PUT">(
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

export function admitPublicApiOperation(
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

export function createMutationExecutionContract<Method extends "PATCH" | "POST" | "PUT">(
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

export function hasResponseEntries(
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

export function operationRequiresNmrHttpSignatures(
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

export function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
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
      [...committedStatuses, ...certainty["rejected-statuses"]]
    )
  ) {
    throw new Error(
      `API contract ${operationName} operation must publish closed outcome certainty.`
    );
  }
  return { rejectedStatuses: certainty["rejected-statuses"] };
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
