/** Admits Upload metadata without treating finalization facts as proof of current byte availability. */
import type { ProjectRef } from "./project-ref";
import {
  validateUploadDescription,
  validateUploadMetadataFieldsV1,
  validateUploadMetadataResponseV1,
  validateUploadRef
} from "./generated/validators.js";
declare const uploadRefBrand: unique symbol;
export type UploadRef = string & { readonly [uploadRefBrand]: true };
export const isUploadRef = (value: unknown): value is UploadRef => validateUploadRef(value);
export const isUploadDescription = (value: unknown): value is string => validateUploadDescription(value);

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
  if (!validateUploadMetadataResponseV1(value)) return undefined;
  const { schema_id, ...metadata } = value;
  return parseUploadMetadata(metadata);
}

/** Returns validated metadata or absence; hash and finalization time must either both be present or both be null. */
export function parseUploadMetadata(value: unknown): UploadMetadata | undefined {
  if (!validateUploadMetadataFieldsV1(value) || !Number.isSafeInteger(value.byte_length)) {
    return undefined;
  }
  return Object.freeze({
    uploadRef: value.upload_ref as UploadRef, projectRef: value.project_ref as ProjectRef,
    creatorRef: value.creator_ref, description: value.description,
    byteLength: value.byte_length, createdAt: value.created_at,
    contentHash: value.content_hash as string | null,
    finalizedAt: value.finalized_at as string | null
  });
}
