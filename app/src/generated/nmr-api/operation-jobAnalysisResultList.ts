import { validateJobAnalysisResultListResponseV1 } from "./validator-validateJobAnalysisResultListResponseV1.js";
import { validateProblem400_086e920bb20b4957fcc96c44884b607824bb008a8c1b153279ed4ac671d371e9 } from "./validator-validateProblem400_086e920bb20b4957fcc96c44884b607824bb008a8c1b153279ed4ac671d371e9.js";
import { validateProblem401_cd46d655ab7225d42925c5278b08135ce7217c35798f36da01c39eb3f0311ffe } from "./validator-validateProblem401_cd46d655ab7225d42925c5278b08135ce7217c35798f36da01c39eb3f0311ffe.js";
import { validateProblem403_8c21dd94abccdf3da973de03cc11788d6ee05edb9151e098077d247f115336f1 } from "./validator-validateProblem403_8c21dd94abccdf3da973de03cc11788d6ee05edb9151e098077d247f115336f1.js";
import { validateProblem408_3c6eb86fd9746d462952fdd08e56280441e4d2d6a687142192ba02671d8af0ff } from "./validator-validateProblem408_3c6eb86fd9746d462952fdd08e56280441e4d2d6a687142192ba02671d8af0ff.js";
import { validateProblem414_7234bc6fcdede067a3c2bfd7f2498c6faf92a1cde3d5176d6c33af3a95fc296d } from "./validator-validateProblem414_7234bc6fcdede067a3c2bfd7f2498c6faf92a1cde3d5176d6c33af3a95fc296d.js";
import { validateProblem431_649afa51af388dbce547a426b10c55019bc8660f88d526dc105d533496aab2c2 } from "./validator-validateProblem431_649afa51af388dbce547a426b10c55019bc8660f88d526dc105d533496aab2c2.js";
import { validateProblem500_4bbb8adc8d7e36417750537a12d4b673dc9e9f14eba15a94a997b4735f091b13 } from "./validator-validateProblem500_4bbb8adc8d7e36417750537a12d4b673dc9e9f14eba15a94a997b4735f091b13.js";
import { validateProblem503_4278e67efcfb46ef3a7c2afe24899e2301b862201b99b01ecd4acf5f62801129 } from "./validator-validateProblem503_4278e67efcfb46ef3a7c2afe24899e2301b862201b99b01ecd4acf5f62801129.js";

export const operation = Object.freeze({
  operationId: "jobAnalysisResultList",
  routeName: "job_analysis_result_list",
  method: "GET",
  pathTemplate: "/v1/jobs/{job_ref}/analysis-results",
  requiresNmrHttpSignatures: true,
  responseSchemaId: "nmr.job.analysis_result.list.response.v1",
  pagination: Object.freeze({"defaultLimit":50,"maximumLimit":100}),
  requestSchema: Object.freeze({"schemaId":"nmr.job.analysis_result.list.request.v1","schemaName":"JobAnalysisResultListRequestV1"}),
  request: Object.freeze({ kind: "empty" }),
  maxQueryBytes: 2048,
  maxRequestBodyBytes: 0,
  maxResponseBytes: 2097152,
  authorizationActions: Object.freeze(["nmr.job.result.read"]),
  topology: Object.freeze({ headerName: "Nmr-Api-Topology", values: Object.freeze(["dev-local","dev","web"]), requiredStatuses: Object.freeze([200,400,401,403,408,414,431,500,503]) }),
  problems: Object.freeze([
    Object.freeze({ status: 400, validate: validateProblem400_086e920bb20b4957fcc96c44884b607824bb008a8c1b153279ed4ac671d371e9 }),
    Object.freeze({ status: 401, validate: validateProblem401_cd46d655ab7225d42925c5278b08135ce7217c35798f36da01c39eb3f0311ffe }),
    Object.freeze({ status: 403, validate: validateProblem403_8c21dd94abccdf3da973de03cc11788d6ee05edb9151e098077d247f115336f1 }),
    Object.freeze({ status: 408, validate: validateProblem408_3c6eb86fd9746d462952fdd08e56280441e4d2d6a687142192ba02671d8af0ff }),
    Object.freeze({ status: 414, validate: validateProblem414_7234bc6fcdede067a3c2bfd7f2498c6faf92a1cde3d5176d6c33af3a95fc296d }),
    Object.freeze({ status: 431, validate: validateProblem431_649afa51af388dbce547a426b10c55019bc8660f88d526dc105d533496aab2c2 }),
    Object.freeze({ status: 500, validate: validateProblem500_4bbb8adc8d7e36417750537a12d4b673dc9e9f14eba15a94a997b4735f091b13 }),
    Object.freeze({ status: 503, validate: validateProblem503_4278e67efcfb46ef3a7c2afe24899e2301b862201b99b01ecd4acf5f62801129 })
  ]),
  successes: Object.freeze([
    Object.freeze({ status: 200, kind: "json", schemaName: "JobAnalysisResultListResponseV1", validate: validateJobAnalysisResultListResponseV1 })
  ] as const)
});
