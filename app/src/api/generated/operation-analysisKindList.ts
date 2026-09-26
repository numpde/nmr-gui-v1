import { validateAnalysisKindListResponseV1 } from "./validators.js";

export const operation = Object.freeze({
  operationId: "analysisKindList",
  method: "GET",
  pathTemplate: "/v1/analysis-kinds",
  responseSchemaId: "nmr.analysis_kind.list.response.v1",
  pagination: Object.freeze({"defaultLimit":50,"maximumLimit":100}),
  request: Object.freeze({ kind: "empty" }),
  maxQueryBytes: 2048,
  maxRequestBodyBytes: 0,
  maxResponseBytes: 262144,
  authorizationActions: Object.freeze(["nmr.analysis_kind.list"]),
  successes: Object.freeze([
    Object.freeze({ status: 200, kind: "json", schemaName: "AnalysisKindListResponseV1", validate: validateAnalysisKindListResponseV1 })
  ])
});
