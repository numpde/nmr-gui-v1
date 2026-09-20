import { isUploadFilename, isUploadMediaType } from "./upload-presentation";
/** Correlates signed Upload responses to captured request facts; store capabilities leave this boundary only as transient grants. */
import type { ApiClient } from "./client";
import { hasExactKeys, isRecord } from "../protocol/object-shape";
import { tryParseJsonWithUniqueObjectNames } from "../protocol/strict-json";
import { isOperationRef, type OperationRef } from "./operation-ref";
import { isProjectRef, type ProjectRef } from "./project-ref";
import { isPrincipalRef } from "./principal-ref";
import { isPublicDateTimeString } from "./public-date-time";
import { isSha256Fingerprint } from "./sha256-fingerprint";
import { isUploadRef, isUploadDescription, type UploadRef } from "./upload-metadata";
import { requirePublicApiOperation, requirePublicComponentSchemaId, requirePublicStringSchemaContract,
  PUBLIC_CONTRACT_SOURCE, readPublicStringShape, matchesPublicStringShape } from "./public-contract-source";
import { admitPublicApiOperation, createMutationExecutionContract, operationRequiresNmrHttpSignatures } from "./public-operation-contract";
import { isStandardJsonSuccessResponse } from "./standard-json-response";
import { executeSignedJsonFetch, type SignedBodylessPostRequest, type SignedPostRequest } from "./signed-fetch-transport";
import { signedJsonMutationFailure, type SignedJsonMutationFailure } from "./signed-json-mutation-failure";

const create = requireUploadPostOperation("/v1/uploads", "UploadCreateResponseV1", [200, 201], true);
const publish = requireUploadPostOperation("/v1/uploads/{upload_ref}/publish-capability", "UploadPublishCapabilityResponseV1", [200], false);
const finalize = requireUploadPostOperation("/v1/uploads/{upload_ref}/finalize", "UploadFinalizeResponseV1", [200], false);

const createRequestSchema = requirePublicComponentSchemaId("UploadCreateRequestV2");
const createSchema = requirePublicComponentSchemaId("UploadCreateResponseV1");
const publishSchema = requirePublicComponentSchemaId("UploadPublishCapabilityResponseV1");
const finalizeSchema = requirePublicComponentSchemaId("UploadFinalizeResponseV1");
const capability = readPublicStringShape(PUBLIC_CONTRACT_SOURCE.getSchema("UploadTransferCapability"), "Upload transfer capability");
const storeUrl = requirePublicStringSchemaContract("UploadStoreURL");

function requireUploadPostOperation(path: string, responseSchema: string, committedStatuses: readonly number[], jsonBody: boolean) {
  const operation = requirePublicApiOperation(path, "post");
  const responses = operation.responses;
  if (!operationRequiresNmrHttpSignatures(operation) || operation["x-nmr-requires-content-digest"] !== jsonBody ||
    (!jsonBody && operation["x-nmr-max-request-body-bytes"] !== 0) || !isRecord(responses) ||
    !committedStatuses.every((status) => isStandardJsonSuccessResponse(responses[String(status)], responseSchema))) {
    throw new Error(`Upload operation ${path} must preserve its signed request and JSON response contract.`);
  }
  return createMutationExecutionContract("POST", path, admitPublicApiOperation(operation), path, committedStatuses);
}

export type UploadReservation = Readonly<{
  operationRef: OperationRef; projectRef: ProjectRef; byteLength: number; description: string; filename: string; mediaType: string;
}>;
export type UploadReceipt = Readonly<{
  uploadRef: UploadRef; projectRef: ProjectRef; byteLength: number; createdAt: string;
}>;
export type UploadPublicationGrant = Readonly<{
  uploadRef: UploadRef; uploadUrl: string; capability: string; expectedByteLength: number;
}>;
export type UploadFinalization = UploadReceipt & Readonly<{ contentHash: string; finalizedAt: string }>;
export type UploadMutationResult<Value> =
  | Readonly<{ status: "success"; httpStatus: number; response: Value }>
  | SignedJsonMutationFailure;

/** Serializes an admitted reservation for exact operation and body replay after an uncertain create. */
export function buildUploadReservationBody(value: UploadReservation): string {
  if (!isOperationRef(value.operationRef) || !isProjectRef(value.projectRef) ||
    !Number.isSafeInteger(value.byteLength) || value.byteLength < 1 || !isUploadDescription(value.description) || !isUploadFilename(value.filename) || !isUploadMediaType(value.mediaType)) {
    throw new Error("Upload reservation requires a Project, operation reference, nonempty file and valid description.");
  }
  return JSON.stringify({ schema_id: createRequestSchema, filename: value.filename, media_type: value.mediaType, operation_ref: value.operationRef, project_ref: value.projectRef,
    byte_length: value.byteLength, description: value.description });
}

/** Keeps the validated opaque reference literal; the public signer rejects percent-encoded path components. */
export function buildUploadOperationUrl(api: ApiClient, ref: UploadRef,
  operation: "publish-capability" | "finalize"): string {
  return api.url(`/v1/uploads/${ref}/${operation}`);
}

function requireUploadOperationUrl(url: string, ref: UploadRef, suffix: string): void {
  const parsed = new URL(url);
  if (parsed.pathname !== `/v1/uploads/${ref}${suffix}` || parsed.search !== "" || parsed.hash !== "") {
    throw new Error("Signed Upload request must target the expected Upload and operation.");
  }
}

/** Accepts fresh or replayed reservation receipts only when they match the original signed reservation and creator. */
export async function runUploadCreate(request: SignedPostRequest & Readonly<{
  reservation: UploadReservation; principalRef: string;
}>, fetchImpl: typeof fetch = globalThis.fetch): Promise<UploadMutationResult<UploadReceipt>> {
  const reservation = { ...request.reservation };
  const { principalRef } = request;
  const url = new URL(request.signedRequest.url);
  if (url.pathname !== "/v1/uploads" || url.search !== "" || url.hash !== "" ||
    request.signedRequest.body !== buildUploadReservationBody(reservation)) {
    throw new Error("Signed Upload reservation changed its route or original body.");
  }
  const result = await executeSignedJsonFetch(request, create.operation, fetchImpl);
  const invalid = () => signedJsonMutationFailure(result, create.isDefinitiveRejectionStatus, "Upload reservation");
  if (result.kind !== "response" || ![200, 201].includes(result.httpStatus)) return invalid();
  const parsed = tryParseJsonWithUniqueObjectNames(result.bodyText);
  if (!parsed.ok || !isRecord(parsed.value)) return invalid();
  const value = parsed.value;
  if (!hasExactKeys(value, ["schema_id", "upload_ref", "project_ref", "operation_ref", "request_fingerprint",
    "creator_ref", "byte_length", "created_at", "replayed"]) || value.schema_id !== createSchema ||
    !isUploadRef(value.upload_ref) || value.project_ref !== reservation.projectRef ||
    value.operation_ref !== reservation.operationRef || !isSha256Fingerprint(value.request_fingerprint) ||
    !isPrincipalRef(value.creator_ref) || value.creator_ref !== principalRef ||
    value.byte_length !== reservation.byteLength || !isPublicDateTimeString(value.created_at) ||
    value.replayed !== (result.httpStatus === 200)) return invalid();
  return { status: "success", httpStatus: result.httpStatus, response: {
    uploadRef: value.upload_ref, projectRef: reservation.projectRef,
    byteLength: reservation.byteLength, createdAt: value.created_at
  } };
}

/** Returns a transient HTTPS publication grant only for the reserved Upload and byte count. */
export async function runUploadPublishCapability(request: SignedBodylessPostRequest & Readonly<{
  upload: UploadReceipt;
}>, fetchImpl: typeof fetch = globalThis.fetch): Promise<UploadMutationResult<UploadPublicationGrant>> {
  const upload = { ...request.upload };
  requireUploadOperationUrl(request.signedRequest.url, upload.uploadRef, "/publish-capability");
  const result = await executeSignedJsonFetch(request, publish.operation, fetchImpl);
  const invalid = () => signedJsonMutationFailure(result, publish.isDefinitiveRejectionStatus, "File upload authorization");
  if (result.kind !== "response" || result.httpStatus !== 200) return invalid();
  const parsed = tryParseJsonWithUniqueObjectNames(result.bodyText);
  if (!parsed.ok || !isRecord(parsed.value)) return invalid();
  const value = parsed.value;
  if (!hasExactKeys(value, ["schema_id", "upload_ref", "method", "upload_url", "expected_byte_length", "capability", "expires_at"]) ||
    value.schema_id !== publishSchema || value.upload_ref !== upload.uploadRef || value.method !== "PUT" ||
    !storeUrl.matches(value.upload_url) || !matchesPublicStringShape(value.capability, capability) ||
    value.expected_byte_length !== upload.byteLength || !isPublicDateTimeString(value.expires_at)) return invalid();
  let url: URL;
  try { url = new URL(value.upload_url); } catch { return invalid(); }
  if (url.username !== "" || url.password !== "" || url.hash !== "" || url.protocol !== "https:") return invalid();
  return { status: "success", httpStatus: 200, response: {
    uploadRef: upload.uploadRef, uploadUrl: value.upload_url,
    capability: value.capability, expectedByteLength: upload.byteLength
  } };
}

/** Admits finalization facts only for the captured Upload; HTTP failures retain certainty evidence for caller-owned retry policy. */
export async function runUploadFinalize(request: SignedBodylessPostRequest & Readonly<{
  upload: UploadReceipt;
}>, fetchImpl: typeof fetch = globalThis.fetch): Promise<UploadMutationResult<UploadFinalization>> {
  const upload = { ...request.upload };
  requireUploadOperationUrl(request.signedRequest.url, upload.uploadRef, "/finalize");
  const result = await executeSignedJsonFetch(request, finalize.operation, fetchImpl);
  const invalid = () => signedJsonMutationFailure(result, finalize.isDefinitiveRejectionStatus, "Upload finalization");
  if (result.kind !== "response" || result.httpStatus !== 200) return invalid();
  const parsed = tryParseJsonWithUniqueObjectNames(result.bodyText);
  if (!parsed.ok || !isRecord(parsed.value)) return invalid();
  const value = parsed.value;
  if (!hasExactKeys(value, ["schema_id", "upload_ref", "project_ref", "byte_length", "content_hash", "created_at", "finalized_at", "replayed"]) ||
    value.schema_id !== finalizeSchema || value.upload_ref !== upload.uploadRef ||
    value.project_ref !== upload.projectRef || value.byte_length !== upload.byteLength ||
    value.created_at !== upload.createdAt || !isSha256Fingerprint(value.content_hash) ||
    !isPublicDateTimeString(value.finalized_at) || typeof value.replayed !== "boolean") return invalid();
  return { status: "success", httpStatus: 200, response: {
    ...upload, contentHash: value.content_hash, finalizedAt: value.finalized_at
  } };
}
