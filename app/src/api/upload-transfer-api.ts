import { isUploadFilename, isUploadMediaType } from "./upload-presentation";
/** Correlates signed Upload responses to captured request facts; store capabilities leave this boundary only as transient grants. */
import type { ApiClient } from "./client";
import { tryParseJsonWithUniqueObjectNames } from "../protocol/strict-json";
import { isOperationRef, type OperationRef } from "./operation-ref";
import { isProjectRef, type ProjectRef } from "./project-ref";
import { isUploadDescription, type UploadRef } from "./upload-metadata";
import { operation as uploadCreateOperation } from "../generated/nmr-api/operation-uploadCreate";
import { operation as uploadPublishOperation } from "../generated/nmr-api/operation-uploadPublishCapability";
import { operation as uploadFinalizeOperation } from "../generated/nmr-api/operation-uploadFinalize";
import { schema as uploadCreateRequestSchema } from "../generated/nmr-api/schema-UploadCreateRequestV2";
import { createMutationExecutionContract, pairedJsonSuccesses, singleJsonSuccess } from "./public-operation-contract";
import { executeSignedJsonFetch, type SignedBodylessPostRequest, type SignedPostRequest } from "./signed-fetch-transport";
import { signedJsonMutationFailure, type SignedJsonMutationFailure } from "./signed-json-mutation-failure";

const create = createMutationExecutionContract(uploadCreateOperation);
const publish = createMutationExecutionContract(uploadPublishOperation);
const finalize = createMutationExecutionContract(uploadFinalizeOperation);
const [replayedCreateSuccess, createdCreateSuccess] = pairedJsonSuccesses(uploadCreateOperation);
const publishSuccess = singleJsonSuccess(uploadPublishOperation);
const finalizeSuccess = singleJsonSuccess(uploadFinalizeOperation);

export const UPLOAD_CREATE_OPERATION = create.operation;
export const UPLOAD_PUBLISH_CAPABILITY_OPERATION = publish.operation;
export const UPLOAD_FINALIZE_OPERATION = finalize.operation;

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
  const body = { schema_id: uploadCreateRequestSchema.schemaId, filename: value.filename,
    media_type: value.mediaType, operation_ref: value.operationRef, project_ref: value.projectRef,
    byte_length: value.byteLength, description: value.description };
  if (!uploadCreateOperation.request.validate(body)) {
    throw new Error("Upload reservation does not match the generated request contract.");
  }
  return JSON.stringify(body);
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
  if (result.kind !== "response") return invalid();
  const success = result.httpStatus === replayedCreateSuccess.status
    ? replayedCreateSuccess
    : result.httpStatus === createdCreateSuccess.status
      ? createdCreateSuccess
      : undefined;
  if (success === undefined) return invalid();
  const parsed = tryParseJsonWithUniqueObjectNames(result.bodyText);
  if (!parsed.ok || !success.validate(parsed.value)) return invalid();
  const value = parsed.value;
  if (value.project_ref !== reservation.projectRef ||
    value.operation_ref !== reservation.operationRef || value.creator_ref !== principalRef ||
    value.byte_length !== reservation.byteLength ||
    value.replayed !== (result.httpStatus === replayedCreateSuccess.status)) return invalid();
  return { status: "success", httpStatus: result.httpStatus, response: {
    uploadRef: value.upload_ref as UploadRef, projectRef: reservation.projectRef,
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
  if (result.kind !== "response" || result.httpStatus !== publishSuccess.status) return invalid();
  const parsed = tryParseJsonWithUniqueObjectNames(result.bodyText);
  if (!parsed.ok || !publishSuccess.validate(parsed.value)) return invalid();
  const value = parsed.value;
  if (value.upload_ref !== upload.uploadRef ||
    value.expected_byte_length !== upload.byteLength) return invalid();
  let url: URL;
  try { url = new URL(value.upload_url); } catch { return invalid(); }
  if (url.username !== "" || url.password !== "" || url.hash !== "" || url.protocol !== "https:") return invalid();
  return { status: "success", httpStatus: publishSuccess.status, response: {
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
  if (result.kind !== "response" || result.httpStatus !== finalizeSuccess.status) return invalid();
  const parsed = tryParseJsonWithUniqueObjectNames(result.bodyText);
  if (!parsed.ok || !finalizeSuccess.validate(parsed.value)) return invalid();
  const value = parsed.value;
  if (value.upload_ref !== upload.uploadRef ||
    value.project_ref !== upload.projectRef || value.byte_length !== upload.byteLength ||
    value.created_at !== upload.createdAt) return invalid();
  return { status: "success", httpStatus: finalizeSuccess.status, response: {
    ...upload, contentHash: value.content_hash, finalizedAt: value.finalized_at
  } };
}
