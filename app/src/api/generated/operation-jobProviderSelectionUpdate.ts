import { validateJobProviderSelectionResponseV1, validateJobProviderSelectionUpdateRequestV1 } from "./validators.js";

export const operation = Object.freeze({
  operationId: "jobProviderSelectionUpdate",
  method: "PUT",
  pathTemplate: "/v1/jobs/{job_ref}/providers",
  responseSchemaId: "nmr.job.provider_selection.response.v1",
  request: Object.freeze({ kind: "json", schemaName: "JobProviderSelectionUpdateRequestV1", validate: validateJobProviderSelectionUpdateRequestV1 }),
  maxQueryBytes: 0,
  maxRequestBodyBytes: 65536,
  maxResponseBytes: 65536,
  authorizationActions: Object.freeze(["nmr.job.provider_selection.update"]),
  outcomeCertainty: Object.freeze({"committedStatuses":[200],"rejectedStatuses":[400,401,403,408,413,414,431],"otherwise":"unconfirmed"}),
  successes: Object.freeze([
    Object.freeze({ status: 200, kind: "json", schemaName: "JobProviderSelectionResponseV1", validate: validateJobProviderSelectionResponseV1 })
  ])
});
