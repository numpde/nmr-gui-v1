import { beforeAll, describe, expect, it, vi } from "vitest";

import { requireJobDescription } from "../../../src/api/job-description";
import { requireJobRef } from "../../../src/api/job-ref";
import { requireOperationRef } from "../../../src/api/operation-ref";
import { requireSha256Fingerprint } from "../../../src/api/sha256-fingerprint";
import {
  importClientSigningJson,
  type ImportedSigningCredential
} from "../../../src/auth/client-signing-credential";
import {
  jobDescriptionUpdateStartAdmission
} from "../../../src/features/workspace/job-description-update-start-admission";
import { runningJobList } from "../../../src/features/workspace/job-list-state";
import type { JobRequestScope } from "../../../src/features/workspace/job-request-scope";
import { selectJobSnapshot } from "../../../src/features/workspace/selected-job-state";
import { CLIENT_SIGNING_JSON } from "../helpers/client-signing-credential";
import {
  analysisKindRef,
  principalRef,
  projectRef
} from "../helpers/public-api-refs";

const SCOPE: JobRequestScope = Object.freeze({
  apiOrigin: "https://api.example.test",
  credentialRevision: 7,
  principalRef: principalRef("principal:user:test-user"),
  projectRef: projectRef("project:alpha"),
  jobRef: requireJobRef("Job", "job:one")
});
const DESCRIPTION = requireJobDescription("description", "Original description");
const SELECTED = selectJobSnapshot(SCOPE, Object.freeze({
  submitterRef: SCOPE.principalRef,
  analysisKindRef: analysisKindRef("nmr"),
  createdAt: "2026-08-03T00:00:00Z",
  description: DESCRIPTION,
  jobRef: SCOPE.jobRef,
  operationRef: requireOperationRef("operation", "operation:one"),
  projectRef: SCOPE.projectRef,
  requestFingerprint: requireSha256Fingerprint(
    "request fingerprint",
    `sha256:${"a".repeat(64)}`
  ),
  specificationFingerprint: requireSha256Fingerprint(
    "specification fingerprint",
    `sha256:${"b".repeat(64)}`
  ),
  state: "open" as const
}))!;

let credential: ImportedSigningCredential;

beforeAll(async () => {
  credential = await importClientSigningJson(CLIENT_SIGNING_JSON);
});

function admission(overrides: Partial<Parameters<
  typeof jobDescriptionUpdateStartAdmission
>[0]> = {}) {
  const credentialIsUsable = vi.fn(() => true);
  const input = {
    credential,
    credentialImportRunning: false,
    apiOrigin: SCOPE.apiOrigin,
    scope: SCOPE,
    selectedJob: SELECTED,
    jobList: { status: "idle" } as const,
    update: { status: "idle" } as const,
    credentialIsUsable,
    ...overrides
  };
  return {
    input,
    credentialIsUsable,
    result: jobDescriptionUpdateStartAdmission(input)
  };
}

describe("Job-description-update start admission", () => {
  it("returns one frozen ready result retaining the exact admitted authorities", () => {
    const test = admission();

    expect(test.result).toEqual({
      status: "ready",
      credential,
      scope: SCOPE,
      selectedJob: SELECTED,
      previousUpdate: test.input.update
    });
    expect(Object.isFrozen(test.result)).toBe(true);
    if (test.result.status !== "ready") throw new Error("Expected ready admission.");
    expect(test.result.credential).toBe(credential);
    expect(test.result.scope).toBe(SCOPE);
    expect(test.result.selectedJob).toBe(SELECTED);
    expect(test.result.previousUpdate).toBe(test.input.update);
    expect(test.credentialIsUsable).toHaveBeenCalledWith(
      credential,
      SCOPE.apiOrigin
    );
  });

  it.each([
    ["missing credential", { credential: null }],
    ["running credential import", { credentialImportRunning: true }],
    ["different API origin", { apiOrigin: "https://other-api.example.test" }],
    ["missing scope", { scope: undefined }],
    ["missing selection", { selectedJob: undefined }],
    ["retained selection", {
      selectedJob: Object.freeze({ ...SELECTED, observation: "retained" as const })
    }],
    ["different selected Job", {
      scope: Object.freeze({
        ...SCOPE,
        jobRef: requireJobRef("other Job", "job:other")
      })
    }],
    ["different selected Project scope", {
      scope: Object.freeze({
        ...SCOPE,
        projectRef: projectRef("project:other")
      })
    }],
    ["unusable credential", { credentialIsUsable: vi.fn(() => false) }],
    ["running Job list", {
      jobList: runningJobList(SCOPE, null, [])
    }],
    ["preparing update", {
      update: {
        status: "preparing" as const,
        apiOrigin: SCOPE.apiOrigin,
        actorRef: SCOPE.principalRef,
        projectRef: SCOPE.projectRef,
        jobRef: SCOPE.jobRef,
        description: DESCRIPTION
      }
    }],
    ["running update", {
      update: {
        status: "running" as const,
        apiOrigin: SCOPE.apiOrigin,
        actorRef: SCOPE.principalRef,
        projectRef: SCOPE.projectRef,
        jobRef: SCOPE.jobRef,
        description: DESCRIPTION
      }
    }],
    ["unconfirmed update awaiting observation", {
      update: { status: "unconfirmed" as const, apiOrigin: SCOPE.apiOrigin,
        actorRef: SCOPE.principalRef, projectRef: SCOPE.projectRef, jobRef: SCOPE.jobRef,
        description: DESCRIPTION, message: "The earlier outcome is unknown." }
    }],
    ["untracked update", {
      update: {
        status: "not-tracked" as const,
        apiOrigin: SCOPE.apiOrigin,
        actorRef: SCOPE.principalRef,
        projectRef: SCOPE.projectRef,
        jobRef: SCOPE.jobRef,
        description: DESCRIPTION,
        message: "Tracking paused."
      }
    }]
  ] as const)("blocks %s", (_case, overrides) => {
    const result = admission(overrides).result;

    expect(result).toEqual({ status: "blocked" });
    expect(Object.isFrozen(result)).toBe(true);
  });

  it("does not mutate its authority inputs", () => {
    const update = Object.freeze({ status: "idle" as const });
    const result = admission({ update }).result;

    expect(result.status).toBe("ready");
    expect(update).toEqual({ status: "idle" });
    expect(SELECTED.target.scope).toBe(SCOPE);
  });
});
