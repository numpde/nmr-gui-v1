import { validateJobProviderSelectionResponseV1 } from "./validators.js";

export const operation = Object.freeze({
  operationId: "jobProviderSelectionRead",
  method: "GET",
  pathTemplate: "/v1/jobs/{job_ref}/providers",
  responseSchemaId: "nmr.job.provider_selection.response.v1",
  request: Object.freeze({ kind: "empty" }),
  maxQueryBytes: 0,
  maxRequestBodyBytes: 0,
  maxResponseBytes: 65536,
  authorizationActions: Object.freeze(["nmr.job.read"]),
  successes: Object.freeze([
    Object.freeze({ status: 200, kind: "json", schemaName: "JobProviderSelectionResponseV1", validate: validateJobProviderSelectionResponseV1 })
  ])
});
