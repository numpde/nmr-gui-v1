import { validateJobUploadSetResponseV1, validateProblem400_dd315c1e4ef3214e, validateProblem401_cd46d655ab7225d4, validateProblem403_8c21dd94abccdf3d, validateProblem404_7c6354a531c9a8f2, validateProblem408_3c6eb86fd9746d46, validateProblem414_7234bc6fcdede067, validateProblem431_649afa51af388dbc, validateProblem500_4bbb8adc8d7e3641, validateProblem503_4278e67efcfb46ef } from "./validators.js";

export const operation = Object.freeze({
  operationId: "jobUploadSetRead",
  routeName: "job_upload_set_read",
  method: "GET",
  pathTemplate: "/v1/jobs/{job_ref}/uploads",
  requiresNmrHttpSignatures: true,
  responseSchemaId: "nmr.job.upload_set.response.v1",
  requestSchema: Object.freeze({"schemaId":"nmr.job.upload_set.read.request.v1","schemaName":"JobUploadSetReadRequestV1"}),
  request: Object.freeze({ kind: "empty" }),
  maxQueryBytes: 0,
  maxRequestBodyBytes: 0,
  maxResponseBytes: 65536,
  authorizationActions: Object.freeze(["nmr.job.read"]),
  topology: Object.freeze({ headerName: "Nmr-Api-Topology", values: Object.freeze(["dev-local","dev","web"]), requiredStatuses: Object.freeze([200,400,401,403,404,408,414,431,500,503]) }),
  problems: Object.freeze([
    Object.freeze({ status: 400, validate: validateProblem400_dd315c1e4ef3214e }),
    Object.freeze({ status: 401, validate: validateProblem401_cd46d655ab7225d4 }),
    Object.freeze({ status: 403, validate: validateProblem403_8c21dd94abccdf3d }),
    Object.freeze({ status: 404, validate: validateProblem404_7c6354a531c9a8f2 }),
    Object.freeze({ status: 408, validate: validateProblem408_3c6eb86fd9746d46 }),
    Object.freeze({ status: 414, validate: validateProblem414_7234bc6fcdede067 }),
    Object.freeze({ status: 431, validate: validateProblem431_649afa51af388dbc }),
    Object.freeze({ status: 500, validate: validateProblem500_4bbb8adc8d7e3641 }),
    Object.freeze({ status: 503, validate: validateProblem503_4278e67efcfb46ef })
  ]),
  successes: Object.freeze([
    Object.freeze({ status: 200, kind: "json", schemaName: "JobUploadSetResponseV1", validate: validateJobUploadSetResponseV1 })
  ])
});
