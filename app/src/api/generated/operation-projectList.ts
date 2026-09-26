import { validateProjectListResponseV1 } from "./validators.js";

export const operation = Object.freeze({
  operationId: "projectList",
  method: "GET",
  pathTemplate: "/v1/projects",
  responseSchemaId: "nmr.project.list.response.v1",
  pagination: Object.freeze({"defaultLimit":25,"maximumLimit":25}),
  request: Object.freeze({ kind: "empty" }),
  maxQueryBytes: 2048,
  maxRequestBodyBytes: 0,
  maxResponseBytes: 1048576,
  authorizationActions: Object.freeze(["nmr.project.list"]),
  successes: Object.freeze([
    Object.freeze({ status: 200, kind: "json", schemaName: "ProjectListResponseV1", validate: validateProjectListResponseV1 })
  ])
});
