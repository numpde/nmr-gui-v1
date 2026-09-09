/** Reads Project-scoped metadata pages and rejects foreign, duplicate or malformed Upload entries. */
import type { ApiClient } from "./client";
import { isProjectRef, type ProjectRef } from "./project-ref";
import { encodeQueryComponent } from "../protocol/query-component";
import { hasExactKeys, isRecord, parseUniqueArrayItems } from "../protocol/object-shape";
import { tryParseJsonWithUniqueObjectNames } from "../protocol/strict-json";
import { parseListRequestUrl } from "./public-list-query";
import { executeSignedJsonFetch, type SignedGetRequest } from "./signed-fetch-transport";
import { mapSignedReadFailure, malformedSignedReadFailure, type SignedReadFailure } from "./signed-read-failure";
import { parseUploadMetadata, type UploadMetadata } from "./upload-metadata";
import {
  UPLOAD_LIST_OPERATION, UPLOAD_LIST_CONTRACT_OPERATION, UPLOAD_LIST_DEFAULT_LIMIT,
  UPLOAD_LIST_MAX_ITEMS, UPLOAD_LIST_SCHEMA_ID, isUploadListCursor, type UploadListCursor
} from "./upload-contract";

export type UploadPage = Readonly<{
  uploads: readonly UploadMetadata[];
  nextCursor: UploadListCursor | null;
}>;
export type UploadListResult =
  | { status: "success"; httpStatus: 200; response: UploadPage }
  | SignedReadFailure;
const messages = {
  malformedResponseTitle: "The Upload list could not be verified.",
  timeout: "Loading Uploads timed out. Refresh Uploads to try again.",
  responseTooLarge: "The Upload list exceeded the response limit.",
  networkError: "Loading Uploads failed. Refresh Uploads to try again."
};

/** Builds the signed Project query with the contract’s default page size and an optional opaque continuation. */
export function buildUploadListUrl(api: ApiClient, projectRef: ProjectRef, cursor?: UploadListCursor): string {
  const query = `project_ref=${encodeQueryComponent(projectRef)}&limit=${UPLOAD_LIST_DEFAULT_LIMIT}`;
  return api.url(`/v1/uploads?${query}${cursor === undefined ? "" : `&cursor=${encodeQueryComponent(cursor)}`}`);
}

/** Validates the signed Project query and admits only a bounded page belonging to that Project. */
export async function runUploadList(request: SignedGetRequest, fetchImpl: typeof fetch = globalThis.fetch): Promise<UploadListResult> {
  const { url, pagination } = parseListRequestUrl(request.signedRequest.url, {
    expectedPath: "/v1/uploads", operation: UPLOAD_LIST_CONTRACT_OPERATION,
    allowedNames: ["project_ref", "limit", "cursor"], defaultLimit: UPLOAD_LIST_DEFAULT_LIMIT,
    maxItems: UPLOAD_LIST_MAX_ITEMS, isCursor: isUploadListCursor, label: "Upload-list"
  });
  const projectRef = url.searchParams.get("project_ref");
  if (!isProjectRef(projectRef)) throw new Error("Upload listing requires a Project reference.");
  const result = await executeSignedJsonFetch(request, UPLOAD_LIST_OPERATION, fetchImpl);
  if (result.kind !== "response") return mapSignedReadFailure(result, messages);
  const invalid = () => malformedSignedReadFailure(result.httpStatus, messages.malformedResponseTitle);
  const parsed = tryParseJsonWithUniqueObjectNames(result.bodyText);
  if (result.httpStatus !== 200 || !parsed.ok) return invalid();
  const value = parsed.value;
  if (!isRecord(value) || !hasExactKeys(value, ["schema_id", "project_ref", "uploads", "next_cursor"]) ||
    value.schema_id !== UPLOAD_LIST_SCHEMA_ID || value.project_ref !== projectRef ||
    !Array.isArray(value.uploads) || value.uploads.length > pagination.limit ||
    !(value.next_cursor === null || isUploadListCursor(value.next_cursor))) return invalid();
  const uploads = parseUniqueArrayItems(value.uploads, parseUploadMetadata, (item) => item.uploadRef);
  if (uploads === undefined || uploads.some((item) => item.projectRef !== projectRef)) return invalid();
  return { status: "success", httpStatus: 200, response: { uploads, nextCursor: value.next_cursor } };
}
