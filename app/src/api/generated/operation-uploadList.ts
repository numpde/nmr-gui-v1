import { validateUploadListResponseV1 } from "./validators.js";

export const operation = Object.freeze({
  operationId: "uploadList",
  method: "GET",
  pathTemplate: "/v1/uploads",
  responseSchemaId: "nmr.upload.list.response.v1",
  pagination: Object.freeze({"defaultLimit":50,"maximumLimit":100}),
  request: Object.freeze({ kind: "empty" }),
  maxQueryBytes: 2048,
  maxRequestBodyBytes: 0,
  maxResponseBytes: 4194304,
  authorizationActions: Object.freeze(["nmr.upload.list"]),
  successes: Object.freeze([
    Object.freeze({ status: 200, kind: "json", schemaName: "UploadListResponseV1", validate: validateUploadListResponseV1 })
  ])
});
