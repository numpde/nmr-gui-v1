import { validateAnalysisProviderListResponseV1 } from "./validators.js";

export const operation = Object.freeze({
  operationId: "analysisProviderList",
  method: "GET",
  pathTemplate: "/v1/providers",
  responseSchemaId: "nmr.analysis_provider.list.response.v1",
  pagination: Object.freeze({"defaultLimit":50,"maximumLimit":100}),
  request: Object.freeze({ kind: "empty" }),
  maxQueryBytes: 2048,
  maxRequestBodyBytes: 0,
  maxResponseBytes: 2097152,
  authorizationActions: Object.freeze(["nmr.analysis_provider.list"]),
  successes: Object.freeze([
    Object.freeze({ status: 200, kind: "json", schemaName: "AnalysisProviderListResponseV1", validate: validateAnalysisProviderListResponseV1 })
  ])
});
