import { validateUploadMetadataResponseV1 } from "./validators.js";

export const operation = Object.freeze({
  operationId: "uploadMetadataRead",
  method: "GET",
  pathTemplate: "/v1/uploads/{upload_ref}",
  responseSchemaId: "nmr.upload.metadata.response.v1",
  request: Object.freeze({ kind: "empty" }),
  maxQueryBytes: 0,
  maxRequestBodyBytes: 0,
  maxResponseBytes: 65536,
  authorizationActions: Object.freeze(["nmr.upload.metadata.read"]),
  successes: Object.freeze([
    Object.freeze({ status: 200, kind: "json", schemaName: "UploadMetadataResponseV1", validate: validateUploadMetadataResponseV1 })
  ])
});
