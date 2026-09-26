import { validateJobAnalysisResultListResponseV1 } from "./validators.js";

export const operation = Object.freeze({
  operationId: "jobAnalysisResultList",
  method: "GET",
  pathTemplate: "/v1/jobs/{job_ref}/analysis-results",
  responseSchemaId: "nmr.job.analysis_result.list.response.v1",
  pagination: Object.freeze({"defaultLimit":50,"maximumLimit":100}),
  request: Object.freeze({ kind: "empty" }),
  maxQueryBytes: 2048,
  maxRequestBodyBytes: 0,
  maxResponseBytes: 1048576,
  authorizationActions: Object.freeze(["nmr.job.result.read"]),
  successes: Object.freeze([
    Object.freeze({ status: 200, kind: "json", schemaName: "JobAnalysisResultListResponseV1", validate: validateJobAnalysisResultListResponseV1 })
  ])
});
