import { validateJobCreateResponseV1, validateJobCreateRequestV1 } from "./validators.js";

export const operation = Object.freeze({
  operationId: "jobCreate",
  method: "POST",
  pathTemplate: "/v1/jobs",
  responseSchemaId: "nmr.job.create.response.v1",
  request: Object.freeze({ kind: "json", schemaName: "JobCreateRequestV1", validate: validateJobCreateRequestV1 }),
  maxQueryBytes: 0,
  maxRequestBodyBytes: 524288,
  maxResponseBytes: 65536,
  authorizationActions: Object.freeze(["nmr.analysis.request","nmr.job.create"]),
  outcomeCertainty: Object.freeze({"committedStatuses":[200,201],"rejectedStatuses":[400,401,403,408,409,413,414,431],"otherwise":"unconfirmed"}),
  successes: Object.freeze([
    Object.freeze({ status: 200, kind: "json", schemaName: "JobCreateResponseV1", validate: validateJobCreateResponseV1 }),
    Object.freeze({ status: 201, kind: "json", schemaName: "JobCreateResponseV1", validate: validateJobCreateResponseV1 })
  ])
});
