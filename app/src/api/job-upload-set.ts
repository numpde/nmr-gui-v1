/** Reads and replaces the complete Job attachment set independently of paginated Upload metadata. */
import type { ApiClient } from "./client";
import type { JobRef } from "./job-ref";
import { isUploadRef, type UploadRef } from "./upload-metadata";
import { parseUniqueArrayItems } from "../protocol/object-shape";
import { tryParseJsonWithUniqueObjectNames } from "../protocol/strict-json";
import { operation as readGeneratedOperation } from "../generated/nmr-api/operation-jobUploadSetRead";
import { operation as replaceGeneratedOperation } from "../generated/nmr-api/operation-jobUploadSetReplace";
import { schema as uploadSetSchema } from "../generated/nmr-api/schema-JobUploadSet";
import { apiOperation, createMutationExecutionContract, singleJsonSuccess } from "./public-operation-contract";
import { executeSignedJsonFetch, type SignedGetRequest, type SignedJsonPutRequest } from "./signed-fetch-transport";
import { mapSignedReadFailure, malformedSignedReadFailure, type SignedReadFailure } from "./signed-read-failure";
import { signedJsonMutationFailure, type SignedJsonMutationFailure } from "./signed-json-mutation-failure";

const readOperation = apiOperation(readGeneratedOperation);
const replace = createMutationExecutionContract(replaceGeneratedOperation);
const readSuccess = singleJsonSuccess(readGeneratedOperation);
const replaceSuccess = singleJsonSuccess(replaceGeneratedOperation);
export const JOB_UPLOAD_SET_MAX_ITEMS = uploadSetSchema.maxItems;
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
  const body = { upload_refs: refs };
  if (!replaceGeneratedOperation.request.validate(body)) {
    throw new Error("The Job Upload set does not match the generated request contract.");
  }
  return JSON.stringify(body);
}
function requireRequestUrl(url: string, jobRef: JobRef): void {
  const parsed = new URL(url);
  if (parsed.pathname !== `/v1/jobs/${jobRef}/uploads` || parsed.search !== "" || parsed.hash !== "") {
    throw new Error("Signed attachment request must target the expected Job Upload set.");
  }
}
function parseSet(
  body: string,
  validate: (value: unknown) => value is { upload_refs: unknown }
): JobUploadSet | undefined {
  const parsed = tryParseJsonWithUniqueObjectNames(body);
  if (!parsed.ok || !validate(parsed.value)) return undefined;
  const value = parsed.value;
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
  const response = parseSet(result.bodyText, readSuccess.validate);
  return result.httpStatus === readSuccess.status && response !== undefined
    ? { status: "success", httpStatus: readSuccess.status, response }
    : malformedSignedReadFailure(result.httpStatus, messages.malformedResponseTitle);
}

/** Correlates the returned set with detached signed intent regardless of order; an unconfirmed result must be reconciled by reading. */
export async function runJobUploadSetReplace(request: SignedJsonPutRequest & Readonly<{ jobRef: JobRef }>,
  fetchImpl: typeof fetch = globalThis.fetch): Promise<JobUploadSetReplaceResult> {
  requireRequestUrl(request.signedRequest.url, request.jobRef);
  const parsed = tryParseJsonWithUniqueObjectNames(request.signedRequest.body);
  const intended = parsed.ok && replaceGeneratedOperation.request.validate(parsed.value)
    ? parseRefs(parsed.value.upload_refs) : undefined;
  if (intended === undefined) {
    throw new Error("Signed attachment replacement must contain one valid complete Upload set.");
  }
  const result = await executeSignedJsonFetch(request, replace.operation, fetchImpl);
  if (result.kind === "response" && result.httpStatus === replaceSuccess.status) {
    const response = parseSet(result.bodyText, replaceSuccess.validate);
    if (response !== undefined && response.length === intended.length && response.every((ref) => intended.includes(ref))) {
      return { status: "success", httpStatus: replaceSuccess.status, response };
    }
  }
  return signedJsonMutationFailure(result, replace.isDefinitiveRejectionStatus, "Job attachment update");
}
