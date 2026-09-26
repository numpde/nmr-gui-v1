import { validateJobStateUpdateResponseV1, validateJobStateUpdateRequestV1 } from "./validators.js";

export const operation = Object.freeze({
  operationId: "jobStateUpdate",
  method: "PUT",
  pathTemplate: "/v1/jobs/{job_ref}/state",
  responseSchemaId: "nmr.job.state_update.response.v1",
  request: Object.freeze({ kind: "json", schemaName: "JobStateUpdateRequestV1", validate: validateJobStateUpdateRequestV1 }),
  maxQueryBytes: 0,
  maxRequestBodyBytes: 4096,
  maxResponseBytes: 65536,
  authorizationActions: Object.freeze(["nmr.job.state.update"]),
  outcomeCertainty: Object.freeze({"committedStatuses":[200],"rejectedStatuses":[400,401,403,408,409,413,414,431],"otherwise":"unconfirmed"}),
  successes: Object.freeze([
    Object.freeze({ status: 200, kind: "json", schemaName: "JobStateUpdateResponseV1", validate: validateJobStateUpdateResponseV1 })
  ])
});
