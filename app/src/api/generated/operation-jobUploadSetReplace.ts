import { validateJobUploadSetResponseV1, validateJobUploadSetReplaceRequestV1, validateProblem400_22c1191e70f219a3, validateProblem401_cd46d655ab7225d4, validateProblem403_8c21dd94abccdf3d, validateProblem404_7c6354a531c9a8f2, validateProblem408_3c6eb86fd9746d46, validateProblem409_96983e8ce1a1b9ed, validateProblem413_08bc5e105aff5837, validateProblem414_7234bc6fcdede067, validateProblem431_649afa51af388dbc, validateProblem500_4bbb8adc8d7e3641, validateProblem503_839ec606fb5db671 } from "./validators.js";

export const operation = Object.freeze({
  operationId: "jobUploadSetReplace",
  routeName: "job_upload_set_replace",
  method: "PUT",
  pathTemplate: "/v1/jobs/{job_ref}/uploads",
  requiresNmrHttpSignatures: true,
  responseSchemaId: "nmr.job.upload_set.response.v1",
  requestSchema: Object.freeze({"schemaId":"nmr.job.upload_set.replace.request.v1","schemaName":"JobUploadSetReplaceRequestV1"}),
  request: Object.freeze({ kind: "json", schemaName: "JobUploadSetReplaceRequestV1", validate: validateJobUploadSetReplaceRequestV1 }),
  maxQueryBytes: 0,
  maxRequestBodyBytes: 65536,
  maxResponseBytes: 65536,
  authorizationActions: Object.freeze(["nmr.job.upload_set.replace"]),
  outcomeCertainty: Object.freeze({"committedStatuses":[200],"rejectedStatuses":[400,401,403,404,408,409,413,414,431],"otherwise":"unconfirmed"}),
  topology: Object.freeze({ headerName: "Nmr-Api-Topology", values: Object.freeze(["dev-local","dev","web"]), requiredStatuses: Object.freeze([200,400,401,403,404,408,409,413,414,431,500,503]) }),
  problems: Object.freeze([
    Object.freeze({ status: 400, validate: validateProblem400_22c1191e70f219a3 }),
    Object.freeze({ status: 401, validate: validateProblem401_cd46d655ab7225d4 }),
    Object.freeze({ status: 403, validate: validateProblem403_8c21dd94abccdf3d }),
    Object.freeze({ status: 404, validate: validateProblem404_7c6354a531c9a8f2 }),
    Object.freeze({ status: 408, validate: validateProblem408_3c6eb86fd9746d46 }),
    Object.freeze({ status: 409, validate: validateProblem409_96983e8ce1a1b9ed }),
    Object.freeze({ status: 413, validate: validateProblem413_08bc5e105aff5837 }),
    Object.freeze({ status: 414, validate: validateProblem414_7234bc6fcdede067 }),
    Object.freeze({ status: 431, validate: validateProblem431_649afa51af388dbc }),
    Object.freeze({ status: 500, validate: validateProblem500_4bbb8adc8d7e3641 }),
    Object.freeze({ status: 503, validate: validateProblem503_839ec606fb5db671 })
  ]),
  successes: Object.freeze([
    Object.freeze({ status: 200, kind: "json", schemaName: "JobUploadSetResponseV1", validate: validateJobUploadSetResponseV1 })
  ])
});
