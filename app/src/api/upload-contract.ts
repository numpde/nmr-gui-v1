/** Generated Project Upload-list transport facts shared by state and endpoint code. */
import { operation } from "../generated/nmr-api/operation-uploadList";
import { validateUploadListCursorToken } from "../generated/nmr-api/validator-validateUploadListCursorToken.js";
import { apiOperation } from "./public-operation-contract";

export const UPLOAD_LIST_DEFAULT_LIMIT = operation.pagination.defaultLimit;
export const UPLOAD_LIST_MAX_ITEMS = operation.pagination.maximumLimit;
export const UPLOAD_LIST_SCHEMA_ID = operation.responseSchemaId;
export const UPLOAD_LIST_CONTRACT_OPERATION = operation;
export const UPLOAD_LIST_OPERATION = apiOperation(operation);

declare const cursorBrand: unique symbol;
export type UploadListCursor = string & { readonly [cursorBrand]: true };
export const isUploadListCursor = (value: unknown): value is UploadListCursor =>
  validateUploadListCursorToken(value);
