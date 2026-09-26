import { validateUploadMetadataResponseV1, validateUploadDescriptionUpdateRequestV1 } from "./validators.js";

export const operation = Object.freeze({
  operationId: "uploadDescriptionUpdate",
  method: "PATCH",
  pathTemplate: "/v1/uploads/{upload_ref}",
  responseSchemaId: "nmr.upload.metadata.response.v1",
  request: Object.freeze({ kind: "json", schemaName: "UploadDescriptionUpdateRequestV1", validate: validateUploadDescriptionUpdateRequestV1 }),
  maxQueryBytes: 0,
  maxRequestBodyBytes: 65536,
  maxResponseBytes: 65536,
  authorizationActions: Object.freeze(["nmr.upload.description.update"]),
  outcomeCertainty: Object.freeze({"committedStatuses":[200],"rejectedStatuses":[400,401,403,404,408,413,414,431],"otherwise":"unconfirmed"}),
  successes: Object.freeze([
    Object.freeze({ status: 200, kind: "json", schemaName: "UploadMetadataResponseV1", validate: validateUploadMetadataResponseV1 })
  ])
});
