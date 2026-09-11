/** Reads and replaces the complete Job attachment set independently of paginated Upload metadata. */
import type { ApiClient } from "./client";
import type { JobRef } from "./job-ref";
import { isUploadRef, type UploadRef } from "./upload-metadata";
import { hasExactKeys, isRecord, parseUniqueArrayItems } from "../protocol/object-shape";
import { tryParseJsonWithUniqueObjectNames } from "../protocol/strict-json";
import { PUBLIC_CONTRACT_SOURCE, requirePublicApiOperation, requirePublicComponentSchemaId } from "./public-contract-source";
import { admitPublicApiOperation, createMutationExecutionContract, jsonApiOperation, operationRequiresNmrHttpSignatures } from "./public-operation-contract";
import { isStandardJsonSuccessResponse } from "./standard-json-response";
import { executeSignedJsonFetch, type SignedGetRequest, type SignedJsonPutRequest } from "./signed-fetch-transport";
import { mapSignedReadFailure, malformedSignedReadFailure, type SignedReadFailure } from "./signed-read-failure";
import { signedJsonMutationFailure, type SignedJsonMutationFailure } from "./signed-json-mutation-failure";

const path = "/v1/jobs/{job_ref}/uploads";
const readContract = requirePublicApiOperation(path, "get");
const replaceContract = requirePublicApiOperation(path, "put");
for (const operation of [readContract, replaceContract]) {
  if (!operationRequiresNmrHttpSignatures(operation) || !isRecord(operation.responses) ||
    !isStandardJsonSuccessResponse(operation.responses["200"], "JobUploadSetResponseV1")) {
    throw new Error("Job Upload sets must preserve their signed JSON response contract.");
  }
}
const readOperation = jsonApiOperation("GET", path, admitPublicApiOperation(readContract));
const replace = createMutationExecutionContract("PUT", path, admitPublicApiOperation(replaceContract), "Job Upload replacement", [200]);
const schemaId = requirePublicComponentSchemaId("JobUploadSetResponseV1");
const setSchema = PUBLIC_CONTRACT_SOURCE.getSchema("JobUploadSet");
if (setSchema?.type !== "array" || setSchema.uniqueItems !== true ||
  typeof setSchema.maxItems !== "number" || !Number.isSafeInteger(setSchema.maxItems) || setSchema.maxItems < 1) {
  throw new Error("Job Upload sets must publish a positive unique-reference limit.");
}
export const JOB_UPLOAD_SET_MAX_ITEMS = setSchema.maxItems;
export type JobUploadSet = readonly UploadRef[];
type Success = Readonly<{ status: "success"; httpStatus: 200; response: JobUploadSet }>;
export type JobUploadSetReadResult = Success | SignedReadFailure;
export type JobUploadSetReplaceResult = Success | SignedJsonMutationFailure;

/** Uses the literal validated Job reference required by the signed public route. */
export function buildJobUploadSetUrl(api: ApiClient, jobRef: JobRef): string {
  return api.url(`/v1/jobs/${jobRef}/uploads`);
}
/** Serializes a complete unique attachment set within the public limit; omitted references will be detached. */
export function buildJobUploadSetBody(refs: JobUploadSet): string {
  if (refs.length > JOB_UPLOAD_SET_MAX_ITEMS || refs.some((ref) => !isUploadRef(ref)) || new Set(refs).size !== refs.length) {
    throw new Error(`A Job can attach at most ${JOB_UPLOAD_SET_MAX_ITEMS} distinct Upload references.`);
  }
  return JSON.stringify({ upload_refs: refs });
}
function requireRequestUrl(url: string, jobRef: JobRef): void {
  const parsed = new URL(url);
  if (parsed.pathname !== `/v1/jobs/${jobRef}/uploads` || parsed.search !== "" || parsed.hash !== "") {
    throw new Error("Signed attachment request must target the expected Job Upload set.");
  }
}
function parseSet(body: string): JobUploadSet | undefined {
  const parsed = tryParseJsonWithUniqueObjectNames(body);
  if (!parsed.ok || !isRecord(parsed.value)) return undefined;
  const value = parsed.value;
  if (!hasExactKeys(value, ["schema_id", "upload_refs"]) || value.schema_id !== schemaId ||
    !Array.isArray(value.upload_refs) || value.upload_refs.length > JOB_UPLOAD_SET_MAX_ITEMS) return undefined;
  return parseRefs(value.upload_refs);
}
function parseRefs(value: unknown): JobUploadSet | undefined {
  if (!Array.isArray(value) || value.length > JOB_UPLOAD_SET_MAX_ITEMS) return undefined;
  const refs = parseUniqueArrayItems(value, (ref) => isUploadRef(ref) ? ref : undefined, (ref) => ref);
  return refs === undefined ? undefined : Object.freeze(refs);
}

/** Reads the complete attachment set, including references whose metadata has not been loaded. */
export async function runJobUploadSetRead(request: SignedGetRequest & Readonly<{ jobRef: JobRef }>,
  fetchImpl: typeof fetch = globalThis.fetch): Promise<JobUploadSetReadResult> {
  requireRequestUrl(request.signedRequest.url, request.jobRef);
  const result = await executeSignedJsonFetch(request, readOperation, fetchImpl);
  const messages = { malformedResponseTitle: "The Job attachment set could not be verified.",
    timeout: "Reading Job attachments timed out.", responseTooLarge: "The Job attachment set exceeded the response limit.",
    networkError: "Job attachments could not be loaded. Read them again before making changes." };
  if (result.kind !== "response") return mapSignedReadFailure(result, messages);
  const response = parseSet(result.bodyText);
  return result.httpStatus === 200 && response !== undefined
    ? { status: "success", httpStatus: 200, response }
    : malformedSignedReadFailure(result.httpStatus, messages.malformedResponseTitle);
}

/** Correlates the returned set with detached signed intent regardless of order; an unconfirmed result must be reconciled by reading. */
export async function runJobUploadSetReplace(request: SignedJsonPutRequest & Readonly<{ jobRef: JobRef }>,
  fetchImpl: typeof fetch = globalThis.fetch): Promise<JobUploadSetReplaceResult> {
  requireRequestUrl(request.signedRequest.url, request.jobRef);
  const parsed = tryParseJsonWithUniqueObjectNames(request.signedRequest.body);
  const intended = parsed.ok && isRecord(parsed.value) && hasExactKeys(parsed.value, ["upload_refs"])
    ? parseRefs(parsed.value.upload_refs) : undefined;
  if (intended === undefined) {
    throw new Error("Signed attachment replacement must contain one valid complete Upload set.");
  }
  const result = await executeSignedJsonFetch(request, replace.operation, fetchImpl);
  if (result.kind === "response" && result.httpStatus === 200) {
    const response = parseSet(result.bodyText);
    if (response !== undefined && response.length === intended.length && response.every((ref) => intended.includes(ref))) {
      return { status: "success", httpStatus: 200, response };
    }
  }
  return signedJsonMutationFailure(result, replace.isDefinitiveRejectionStatus, "Job attachment update");
}
