import { validateUploadCreateResponseV1, validateUploadCreateAcceptedRequestV1 } from "./validators.js";

export const operation = Object.freeze({
  operationId: "uploadCreate",
  method: "POST",
  pathTemplate: "/v1/uploads",
  responseSchemaId: "nmr.upload.create.response.v1",
  request: Object.freeze({ kind: "json", schemaName: "UploadCreateAcceptedRequestV1", validate: validateUploadCreateAcceptedRequestV1 }),
  maxQueryBytes: 0,
  maxRequestBodyBytes: 65536,
  maxResponseBytes: 65536,
  authorizationActions: Object.freeze(["nmr.upload.create"]),
  outcomeCertainty: Object.freeze({"committedStatuses":[200,201],"rejectedStatuses":[400,401,403,408,409,413,414,431],"otherwise":"unconfirmed"}),
  successes: Object.freeze([
    Object.freeze({ status: 200, kind: "json", schemaName: "UploadCreateResponseV1", validate: validateUploadCreateResponseV1 }),
    Object.freeze({ status: 201, kind: "json", schemaName: "UploadCreateResponseV1", validate: validateUploadCreateResponseV1 })
  ])
});
