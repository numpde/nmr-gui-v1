import { validateProblem400_1b6ee49f7919c93e, validateProblem401_cd46d655ab7225d4, validateProblem408_3c6eb86fd9746d46, validateProblem414_7234bc6fcdede067, validateProblem431_649afa51af388dbc, validateProblem500_4bbb8adc8d7e3641, validateProblem503_4278e67efcfb46ef } from "./validators.js";

export const operation = Object.freeze({
  operationId: "authenticationVerify",
  routeName: "authentication_verify",
  method: "GET",
  pathTemplate: "/v1/authentication/verify",
  requiresNmrHttpSignatures: true,
  request: Object.freeze({ kind: "empty" }),
  maxQueryBytes: 0,
  maxRequestBodyBytes: 0,
  maxResponseBytes: 4096,
  authorizationActions: Object.freeze([]),
  topology: Object.freeze({ headerName: "Nmr-Api-Topology", values: Object.freeze(["dev-local","dev","web"]), requiredStatuses: Object.freeze([204,400,401,408,414,431,500,503]) }),
  problems: Object.freeze([
    Object.freeze({ status: 400, validate: validateProblem400_1b6ee49f7919c93e }),
    Object.freeze({ status: 401, validate: validateProblem401_cd46d655ab7225d4 }),
    Object.freeze({ status: 408, validate: validateProblem408_3c6eb86fd9746d46 }),
    Object.freeze({ status: 414, validate: validateProblem414_7234bc6fcdede067 }),
    Object.freeze({ status: 431, validate: validateProblem431_649afa51af388dbc }),
    Object.freeze({ status: 500, validate: validateProblem500_4bbb8adc8d7e3641 }),
    Object.freeze({ status: 503, validate: validateProblem503_4278e67efcfb46ef })
  ]),
  successes: Object.freeze([
    Object.freeze({ status: 204, kind: "empty" })
  ])
});
