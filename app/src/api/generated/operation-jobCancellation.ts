import { validateJobCancellationResponseV1 } from "./validators.js";

export const operation = Object.freeze({
  operationId: "jobCancellation",
  method: "PUT",
  pathTemplate: "/v1/jobs/{job_ref}/cancellation",
  responseSchemaId: "nmr.job.cancellation.response.v1",
  request: Object.freeze({ kind: "empty" }),
  maxQueryBytes: 0,
  maxRequestBodyBytes: 0,
  maxResponseBytes: 65536,
  authorizationActions: Object.freeze(["nmr.job.cancel"]),
  outcomeCertainty: Object.freeze({"committedStatuses":[200],"rejectedStatuses":[400,401,403,408,414,431],"otherwise":"unconfirmed"}),
  successes: Object.freeze([
    Object.freeze({ status: 200, kind: "json", schemaName: "JobCancellationResponseV1", validate: validateJobCancellationResponseV1 })
  ])
});
