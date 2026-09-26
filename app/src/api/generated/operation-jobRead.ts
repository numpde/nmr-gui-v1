import { validateJobReadResponseV1, validateProblem400_fb7d2f9b29c13f1f, validateProblem401_cd46d655ab7225d4, validateProblem403_8c21dd94abccdf3d, validateProblem408_3c6eb86fd9746d46, validateProblem414_7234bc6fcdede067, validateProblem431_649afa51af388dbc, validateProblem500_4bbb8adc8d7e3641, validateProblem503_4278e67efcfb46ef } from "./validators.js";

export const operation = Object.freeze({
  operationId: "jobRead",
  routeName: "job_read",
  method: "GET",
  pathTemplate: "/v1/jobs/{job_ref}",
  requiresNmrHttpSignatures: true,
  responseSchemaId: "nmr.job.read.response.v1",
  requestSchema: Object.freeze({"schemaId":"nmr.job.read.request.v1","schemaName":"JobReadRequestV1"}),
  specificationSchema: Object.freeze({"schemaId":"nmr.job.specification.text.v1","schemaName":"JobSpecificationV1"}),
  request: Object.freeze({ kind: "empty" }),
  maxQueryBytes: 0,
  maxRequestBodyBytes: 0,
  maxResponseBytes: 524288,
  authorizationActions: Object.freeze(["nmr.job.read"]),
  topology: Object.freeze({ headerName: "Nmr-Api-Topology", values: Object.freeze(["dev-local","dev","web"]), requiredStatuses: Object.freeze([200,400,401,403,408,414,431,500,503]) }),
  problems: Object.freeze([
    Object.freeze({ status: 400, validate: validateProblem400_fb7d2f9b29c13f1f }),
    Object.freeze({ status: 401, validate: validateProblem401_cd46d655ab7225d4 }),
    Object.freeze({ status: 403, validate: validateProblem403_8c21dd94abccdf3d }),
    Object.freeze({ status: 408, validate: validateProblem408_3c6eb86fd9746d46 }),
    Object.freeze({ status: 414, validate: validateProblem414_7234bc6fcdede067 }),
    Object.freeze({ status: 431, validate: validateProblem431_649afa51af388dbc }),
    Object.freeze({ status: 500, validate: validateProblem500_4bbb8adc8d7e3641 }),
    Object.freeze({ status: 503, validate: validateProblem503_4278e67efcfb46ef })
  ]),
  successes: Object.freeze([
    Object.freeze({ status: 200, kind: "json", schemaName: "JobReadResponseV1", validate: validateJobReadResponseV1 })
  ])
});
