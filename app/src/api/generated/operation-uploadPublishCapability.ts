import { validateUploadPublishCapabilityResponseV1 } from "./validators.js";

export const operation = Object.freeze({
  operationId: "uploadPublishCapability",
  method: "POST",
  pathTemplate: "/v1/uploads/{upload_ref}/publish-capability",
  responseSchemaId: "nmr.upload.publish_capability.response.v1",
  request: Object.freeze({ kind: "empty" }),
  maxQueryBytes: 0,
  maxRequestBodyBytes: 0,
  maxResponseBytes: 65536,
  authorizationActions: Object.freeze(["nmr.upload.publish_capability.issue"]),
  outcomeCertainty: Object.freeze({"committedStatuses":[200],"rejectedStatuses":[400,401,403,404,408,409,414,431],"otherwise":"unconfirmed"}),
  successes: Object.freeze([
    Object.freeze({ status: 200, kind: "json", schemaName: "UploadPublishCapabilityResponseV1", validate: validateUploadPublishCapabilityResponseV1 })
  ])
});
