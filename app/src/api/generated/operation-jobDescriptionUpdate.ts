import { validateJobDescriptionUpdateResponseV1, validateJobDescriptionUpdateRequestV1 } from "./validators.js";

export const operation = Object.freeze({
  operationId: "jobDescriptionUpdate",
  method: "PATCH",
  pathTemplate: "/v1/jobs/{job_ref}",
  responseSchemaId: "nmr.job.description_update.response.v1",
  request: Object.freeze({ kind: "json", schemaName: "JobDescriptionUpdateRequestV1", validate: validateJobDescriptionUpdateRequestV1 }),
  maxQueryBytes: 0,
  maxRequestBodyBytes: 4096,
  maxResponseBytes: 65536,
  authorizationActions: Object.freeze(["nmr.job.description.update"]),
  outcomeCertainty: Object.freeze({"committedStatuses":[200],"rejectedStatuses":[400,401,403,408,413,414,431],"otherwise":"unconfirmed"}),
  successes: Object.freeze([
    Object.freeze({ status: 200, kind: "json", schemaName: "JobDescriptionUpdateResponseV1", validate: validateJobDescriptionUpdateResponseV1 })
  ])
});
