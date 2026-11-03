import { beforeAll, describe, expect, it } from "vitest";

import { requireJobDescription } from "../../../src/api/job-description";
import { requireOperationRef } from "../../../src/api/operation-ref";
import {
  importClientSigningJson,
} from "../../../src/auth/client-signing-credential";
import type { AdmittedSigningCredential } from "../../../src/features/workspace/credential-session-controller";
import { jobCreateStartAdmission } from "../../../src/features/workspace/job-create-start-admission";
import { createJobCreateWorkflow } from "../../../src/features/workspace/job-create-workflow";
import type { ProjectRequestScope } from "../../../src/features/workspace/project-request-scope";
import { CLIENT_SIGNING_JSON } from "../helpers/client-signing-credential";
import {
  analysisKindRef,
  principalRef,
  projectRef
} from "../helpers/public-api-refs";

const API_ORIGIN = "https://api.example.test";
const ACTOR = principalRef("principal:user:owner");
const SCOPE = Object.freeze({
  apiOrigin: API_ORIGIN,
  credentialRevision: 1,
  principalRef: ACTOR,
  projectRef: projectRef("project:one")
}) satisfies ProjectRequestScope;
const WORKFLOW = createJobCreateWorkflow(Object.freeze({
  identity: Object.freeze({
    operationRef: requireOperationRef("operation", "operation:one")
  }),
  analysisKindSelection: { ref: analysisKindRef("nmr") },
  description: requireJobDescription("description", "Proton reference"),
  specification: "1H NMR"
}));

let credential: AdmittedSigningCredential;

beforeAll(async () => {
  credential = {
    ...(await importClientSigningJson(CLIENT_SIGNING_JSON)),
    principalRef: ACTOR
  };
});

function admission(
  overrides: Partial<Parameters<typeof jobCreateStartAdmission>[0]> = {}
) {
  return jobCreateStartAdmission({
    workflow: WORKFLOW,
    currentWorkflow: WORKFLOW,
    credential,
    credentialImportRunning: false,
    apiOrigin: API_ORIGIN,
    projectLoading: false,
    scope: SCOPE,
    analysisKindSelectionAdmitted: true,
    credentialIsUsable: (candidate, origin) =>
      candidate !== null && origin.startsWith("https://"),
    ...overrides
  });
}

describe("Job-create start admission", () => {
  it("retains the exact admitted workflow, credential, and Project scope", () => {
    const result = admission();

    expect(result).toEqual({
      status: "ready",
      workflow: WORKFLOW,
      credential,
      scope: SCOPE
    });
    if (result.status !== "ready") throw new Error("Expected ready admission.");
    expect(result.workflow).toBe(WORKFLOW);
    expect(result.credential).toBe(credential);
    expect(result.scope).toBe(SCOPE);
    expect(Object.isFrozen(result)).toBe(true);
  });

  it.each([
    ["workflow-unavailable", { currentWorkflow: { ...WORKFLOW } }],
    ["credential-import", { credentialImportRunning: true }],
    ["credential-required", { credential: null }],
    ["project-loading", { projectLoading: true }],
    ["project-required", { scope: undefined }],
    ["analysis-kind-required", { analysisKindSelectionAdmitted: false }]
  ] as const)("reports %s without manufacturing an admission", (reason, overrides) => {
    const result = admission(overrides);

    expect(result).toEqual({ status: "blocked", reason });
    expect(Object.isFrozen(result)).toBe(true);
  });
});
