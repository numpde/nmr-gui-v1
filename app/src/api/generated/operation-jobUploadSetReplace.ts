import { validateJobUploadSetResponseV1, validateJobUploadSetReplaceRequestV1 } from "./validators.js";

export const operation = Object.freeze({
  operationId: "jobUploadSetReplace",
  method: "PUT",
  pathTemplate: "/v1/jobs/{job_ref}/uploads",
  responseSchemaId: "nmr.job.upload_set.response.v1",
  request: Object.freeze({ kind: "json", schemaName: "JobUploadSetReplaceRequestV1", validate: validateJobUploadSetReplaceRequestV1 }),
  maxQueryBytes: 0,
  maxRequestBodyBytes: 65536,
  maxResponseBytes: 65536,
  authorizationActions: Object.freeze(["nmr.job.upload_set.replace"]),
  outcomeCertainty: Object.freeze({"committedStatuses":[200],"rejectedStatuses":[400,401,403,404,408,409,413,414,431],"otherwise":"unconfirmed"}),
  successes: Object.freeze([
    Object.freeze({ status: 200, kind: "json", schemaName: "JobUploadSetResponseV1", validate: validateJobUploadSetResponseV1 })
  ])
});
