/** Admits Upload metadata without treating finalization facts as proof of current byte availability. */
import { hasExactKeys, isRecord } from "../protocol/object-shape";
import { isProjectRef, type ProjectRef } from "./project-ref";
import { isPrincipalRef } from "./principal-ref";
import { isPublicDateTimeString } from "./public-date-time";
import { isSha256Fingerprint } from "./sha256-fingerprint";
import {
  requirePublicStringSchemaContract,
  requirePublicStringExclusionContract,
  requirePublicComponentSchemaId
} from "./public-contract-source";

const reference = requirePublicStringSchemaContract("UploadRef");
const description = requirePublicStringExclusionContract("UploadDescription");
const metadataSchema = requirePublicComponentSchemaId("UploadMetadataResponseV1");
declare const uploadRefBrand: unique symbol;
export type UploadRef = string & { readonly [uploadRefBrand]: true };
export const isUploadRef = (value: unknown): value is UploadRef => reference.matches(value);
export const isUploadDescription = (value: unknown): value is string => description.matches(value);

export type UploadMetadata = Readonly<{
  uploadRef: UploadRef;
  projectRef: ProjectRef;
  creatorRef: string;
  description: string;
  byteLength: number;
  createdAt: string;
  contentHash: string | null;
  finalizedAt: string | null;
}>;

export function parseUploadMetadataResponse(value: unknown): UploadMetadata | undefined {
  if (!isRecord(value) || value.schema_id !== metadataSchema) return undefined;
  const { schema_id, ...metadata } = value;
  return parseUploadMetadata(metadata);
}

/** Returns validated metadata or absence; hash and finalization time must either both be present or both be null. */
export function parseUploadMetadata(value: unknown): UploadMetadata | undefined {
  if (!isRecord(value) || !hasExactKeys(value, [
    "upload_ref", "project_ref", "creator_ref", "description", "byte_length",
    "created_at", "content_hash", "finalized_at"
  ]) || !isUploadRef(value.upload_ref) || !isProjectRef(value.project_ref) ||
    !isPrincipalRef(value.creator_ref) || !isUploadDescription(value.description) ||
    typeof value.byte_length !== "number" || !Number.isSafeInteger(value.byte_length) ||
    value.byte_length < 1 || !isPublicDateTimeString(value.created_at)) return undefined;
  if (!(value.content_hash === null && value.finalized_at === null) &&
    !(isSha256Fingerprint(value.content_hash) && isPublicDateTimeString(value.finalized_at))) {
    return undefined;
  }
  return Object.freeze({
    uploadRef: value.upload_ref, projectRef: value.project_ref,
    creatorRef: value.creator_ref, description: value.description,
    byteLength: value.byte_length, createdAt: value.created_at,
    contentHash: value.content_hash as string | null,
    finalizedAt: value.finalized_at as string | null
  });
}
