import { validateJobAnalysisResultReadResponseV1 } from "./validators.js";

export const operation = Object.freeze({
  operationId: "jobAnalysisResultRead",
  method: "GET",
  pathTemplate: "/v1/jobs/{job_ref}/analysis-results/{analysis_result_ref}",
  responseSchemaId: "nmr.job.analysis_result.read.response.v1",
  request: Object.freeze({ kind: "empty" }),
  maxQueryBytes: 0,
  maxRequestBodyBytes: 0,
  maxResponseBytes: 2097152,
  authorizationActions: Object.freeze(["nmr.job.result.read"]),
  successes: Object.freeze([
    Object.freeze({ status: 200, kind: "json", schemaName: "JobAnalysisResultReadResponseV1", validate: validateJobAnalysisResultReadResponseV1 })
  ])
});
