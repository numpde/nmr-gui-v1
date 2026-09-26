import {
  createOperationProblemResponseContract,
  type GeneratedProblemResponse,
  type ProblemResponseContract
} from "./problem-response";
import {
  createNmrApiTopologyResponseContract,
  type GeneratedTopologyContract,
  type NmrApiTopologyResponseContract
} from "./nmr-api-topology-header";
import { rootContract } from "../generated/nmr-api/root-contract";

export type ApiMethod = "DELETE" | "GET" | "PATCH" | "POST" | "PUT";

type GeneratedOperationBase<Method extends ApiMethod = ApiMethod> = Readonly<{
  operationId: string;
  routeName: string;
  method: Method;
  pathTemplate: string;
  requiresNmrHttpSignatures: true;
  request: Readonly<{ kind: "empty" }> | Readonly<{
    kind: "json";
    schemaName: string;
    validate: (value: unknown) => boolean;
  }>;
  maxQueryBytes: number;
  maxRequestBodyBytes: number;
  maxResponseBytes: number;
  authorizationActions: readonly string[];
  topology: GeneratedTopologyContract;
  problems: readonly GeneratedProblemResponse[];
}>;

export type GeneratedOperation<Method extends ApiMethod = ApiMethod> =
  GeneratedOperationBase<Method>;

type GeneratedOutcomeCertainty = Readonly<{
  committedStatuses: readonly number[];
  rejectedStatuses: readonly number[];
  otherwise: "unconfirmed";
}>;

type GeneratedJsonSuccess<Status extends number = number> = Readonly<{
  status: Status;
  kind: "json";
  schemaName: string;
  validate: (value: unknown) => boolean;
}>;

export type ApiOperation<Method extends ApiMethod> = Readonly<{
  method: Method;
  pathTemplate: string;
  requestBody: "none" | "json";
  maxResponseBytes: number;
  topologyResponse: NmrApiTopologyResponseContract;
  problemResponse: ProblemResponseContract;
}>;

export type MutationExecutionContract<Method extends Exclude<ApiMethod, "GET">> = Readonly<{
  operation: ApiOperation<Method>;
  isDefinitiveRejectionStatus: (httpStatus: number) => boolean;
}>;

export type NoContentApiOperation<Method extends ApiMethod> =
  Omit<ApiOperation<Method>, "maxResponseBytes"> & Readonly<{
    success: Readonly<{
      kind: "no-content";
      httpStatus: 204;
      cacheControl: "no-store";
      maxResponseBytes: number;
    }>;
  }>;

export function apiOperation<Method extends ApiMethod>(
  generated: GeneratedOperation<Method>
): ApiOperation<Method> {
  return Object.freeze({
    method: generated.method,
    pathTemplate: generated.pathTemplate,
    requestBody: generated.request.kind === "json" ? "json" : "none",
    maxResponseBytes: generated.maxResponseBytes,
    topologyResponse: createNmrApiTopologyResponseContract(generated.topology),
    problemResponse: createOperationProblemResponseContract(generated.problems)
  });
}

export function createMutationExecutionContract<
  Method extends "DELETE" | "PATCH" | "POST" | "PUT"
>(
  generated: GeneratedOperation<Method> & Readonly<{
    outcomeCertainty: GeneratedOutcomeCertainty;
  }>
): MutationExecutionContract<Method> {
  const certainty = generated.outcomeCertainty;
  const rejectedStatuses = new Set(certainty.rejectedStatuses);
  return Object.freeze({
    operation: apiOperation(generated),
    isDefinitiveRejectionStatus: (httpStatus: number) =>
      rejectedStatuses.has(httpStatus)
  });
}

export function noContentApiOperation<Method extends ApiMethod>(
  generated: GeneratedOperation<Method> & Readonly<{
    successes: readonly [Readonly<{ status: 204; kind: "empty" }>];
  }>
): NoContentApiOperation<Method> {
  const operation = apiOperation(generated);
  return Object.freeze({
    method: operation.method,
    pathTemplate: operation.pathTemplate,
    requestBody: operation.requestBody,
    success: Object.freeze({
      kind: "no-content",
      httpStatus: generated.successes[0].status,
      cacheControl: rootContract.responseCacheControl,
      maxResponseBytes: generated.maxResponseBytes
    }),
    topologyResponse: operation.topologyResponse,
    problemResponse: operation.problemResponse
  });
}

/** Keep a single-success endpoint's status and validator coupled to one generated tuple. */
export function singleJsonSuccess<const Success extends GeneratedJsonSuccess>(
  generated: Readonly<{
    successes: readonly [Success];
  }>
): Success {
  return generated.successes[0];
}

/** Keep a two-success endpoint's status meanings coupled to one generated tuple. */
export function pairedJsonSuccesses<
  const First extends GeneratedJsonSuccess,
  const Second extends GeneratedJsonSuccess
>(
  generated: Readonly<{
    successes: readonly [First, Second];
  }>
): readonly [First, Second] {
  return generated.successes;
}
