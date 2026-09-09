/** Derives Project Upload listing limits and cursor admission from the public contract. */
import { isRecord } from "../protocol/object-shape";
import {
  requirePublicApiOperation,
  requirePublicComponentSchemaId,
  requirePublicStringSchemaContract
} from "./public-contract-source";
import {
  admitPublicApiOperation,
  jsonApiOperation,
  operationRequiresNmrHttpSignatures
} from "./public-operation-contract";
import { isStandardJsonSuccessResponse } from "./standard-json-response";

const operation = requirePublicApiOperation("/v1/uploads", "get");
if (!operationRequiresNmrHttpSignatures(operation) ||
  operation["x-nmr-requires-content-digest"] !== false ||
  operation["x-nmr-max-request-body-bytes"] !== 0 ||
  !isRecord(operation.responses) ||
  !isStandardJsonSuccessResponse(operation.responses["200"], "UploadListResponseV1")) {
  throw new Error("Upload listing must remain a signed, bodyless JSON read.");
}
const limitParameter = Array.isArray(operation.parameters)
  ? operation.parameters.find((parameter) => isRecord(parameter) && parameter.name === "limit")
  : undefined;
const limits = isRecord(limitParameter) && isRecord(limitParameter.schema)
  ? limitParameter.schema : undefined;
if (limits?.minimum !== 1 || typeof limits.maximum !== "number" ||
  !Number.isSafeInteger(limits.maximum) || typeof limits.default !== "number" ||
  !Number.isSafeInteger(limits.default) || limits.default < 1 || limits.default > limits.maximum) {
  throw new Error("Upload listing must publish valid page limits.");
}
export const UPLOAD_LIST_DEFAULT_LIMIT = limits.default;
export const UPLOAD_LIST_MAX_ITEMS = limits.maximum;
export const UPLOAD_LIST_SCHEMA_ID = requirePublicComponentSchemaId("UploadListResponseV1");
export const UPLOAD_LIST_CONTRACT_OPERATION = operation;
export const UPLOAD_LIST_OPERATION = jsonApiOperation("GET", "/v1/uploads", admitPublicApiOperation(operation));
const cursor = requirePublicStringSchemaContract("UploadListCursorToken");
declare const cursorBrand: unique symbol;
export type UploadListCursor = string & { readonly [cursorBrand]: true };
export const isUploadListCursor = (value: unknown): value is UploadListCursor => cursor.matches(value);
