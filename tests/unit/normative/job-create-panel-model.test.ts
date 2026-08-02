import { describe, expect, it } from "vitest";

import { requireJobDescription } from "../../../src/api/job-description";
import { requireJobRef } from "../../../src/api/job-ref";
import { requireOperationRef } from "../../../src/api/operation-ref";
import { JOB_CREATE_RESPONSE_SCHEMA_ID } from "../../../src/api/contract";
import { requireSha256Fingerprint } from "../../../src/api/sha256-fingerprint";
import type { JobCreateWorkflow, PreparedJobCreateAttempt } from "../../../src/features/workspace/job-create-workflow";
import {
  jobCreatePanelModel,
  jobCreateStartBlockedMessage,
  type JobCreatePanelModelInput
} from "../../../src/features/workspace/job-create-panel-model";
import { analysisKindRef, principalRef, projectRef } from "../helpers/public-api-refs";
import { testJobSpecification } from "../helpers/job-specification";

const ACTOR = principalRef("principal:one");
const PROJECT = projectRef("project:alpha");
const OTHER_PROJECT = projectRef("project:other");
const DRAFT = {
  identity: {
    jobRef: requireJobRef("test Job reference", "job:one"),
    operationRef: requireOperationRef("test operation reference", "operation:one")
  },
  analysisKindRef: analysisKindRef("nmr"),
  description: requireJobDescription("test description", "Proton calculation"),
  specification: "1H NMR"
} as const;
const ATTEMPT: PreparedJobCreateAttempt = {
  actorRef: ACTOR,
  draft: { ...DRAFT, specification: testJobSpecification(DRAFT.specification) },
  projectRef: PROJECT,
  body: "{}",
  url: "https://api.example.test/v1/jobs"
};
const COMMITTED: Extract<JobCreateWorkflow, { tag: "committed" }> = {
  tag: "committed",
  attempt: ATTEMPT,
  httpStatus: 201,
  response: {
    schemaId: JOB_CREATE_RESPONSE_SCHEMA_ID,
    actorRef: ACTOR,
    analysisKindRef: ATTEMPT.draft.analysisKindRef,
    createdAt: "2026-08-02T00:00:00Z",
    jobRef: ATTEMPT.draft.identity.jobRef,
    operationRef: ATTEMPT.draft.identity.operationRef,
    projectRef: PROJECT,
    replayed: false,
    requestFingerprint: requireSha256Fingerprint(
      "request fingerprint",
      `sha256:${"a".repeat(64)}`
    ),
    specificationFingerprint: requireSha256Fingerprint(
      "specification fingerprint",
      `sha256:${"b".repeat(64)}`
    )
  }
};

function input(
  workflow: JobCreateWorkflow = { tag: "editing", draft: DRAFT },
  changes: Partial<JobCreatePanelModelInput> = {}
): JobCreatePanelModelInput {
  return {
    workflow,
    draft: workflow.tag === "editing" ? workflow.draft : workflow.attempt.draft,
    retry: { status: "unavailable" },
    observation: { status: "idle" },
    observationDecision: { status: "unavailable" },
    start: { status: "ready" },
    selectedProjectRef: PROJECT,
    currentProjectRef: PROJECT,
    apiOrigin: "https://api.example.test",
    currentPrincipalRef: ACTOR,
    credentialImportOpen: false,
    ...changes
  };
}

describe("jobCreatePanelModel", () => {
  it("projects editing lock and displayed Project", () => {
    expect(jobCreatePanelModel(input())).toMatchObject({
      draftLocked: false,
      displayedProjectRef: PROJECT,
      busyCommand: null
    });
    expect(jobCreatePanelModel(input({
      tag: "signing",
      attempt: ATTEMPT,
      resume: { tag: "editing" }
    }))).toMatchObject({
      draftLocked: true,
      displayedProjectRef: PROJECT,
      busyCommand: "Create job"
    });
  });

  it.each([
    ["credential-import", "Finish or cancel credential import before creating a Job."],
    ["credential-required", "Import a signing credential under an HTTPS API origin before creating a Job."],
    ["project-loading", "Wait for Project loading to finish before creating a Job."],
    ["project-required", "No project selected."],
    ["analysis-kind-required", "No Analysis kind selected."],
    ["workflow-unavailable", "Finish or resolve the current submission before creating another Job."]
  ] as const)("preserves the %s start block message", (reason, message) => {
    expect(jobCreateStartBlockedMessage(reason)).toBe(message);
    expect(jobCreatePanelModel(input(undefined, {
      start: { status: "blocked", reason }
    })).statusMessage).toBe(message);
  });

  it("gives retry blocking precedence over start and workflow messages", () => {
    const rejected: JobCreateWorkflow = {
      tag: "rejected",
      attempt: ATTEMPT,
      rejection: { httpStatus: 409, title: "Conflict" }
    };
    expect(jobCreatePanelModel(input(rejected, {
      retry: { status: "blocked", reason: "credential-import", workflow: rejected }
    })).statusMessage).toBe(
      "Not accepted (409): Conflict — Finish or cancel credential replacement before retrying."
    );
  });

  it("projects running, blocked, not-visible, and failed observation messages", () => {
    const running = jobCreatePanelModel(input(undefined, {
      observation: { status: "running", attempt: ATTEMPT }
    }));
    expect(running.observationStatus).toBe(
      "Checking whether the Job exists. No submission will be sent."
    );
    expect(jobCreatePanelModel(input(undefined, {
      observationDecision: {
        status: "blocked",
        reason: "credential-import",
        attempt: ATTEMPT
      }
    })).observationStatus).toBe(
      "Finish or cancel credential replacement before checking whether the Job was created."
    );
    expect(jobCreatePanelModel(input(undefined, {
      observation: {
        status: "not-visible",
        attempt: ATTEMPT,
        httpStatus: 404,
        message: "Observation failed."
      }
    })).observationStatus).toBe("Observation failed.");
    expect(jobCreatePanelModel(input(undefined, {
      observation: {
        status: "failure",
        attempt: ATTEMPT,
        message: "Observation failed."
      }
    })).observationStatus).toBe("Observation failed.");
  });

  it("correlates not-tracked recovery with origin, actor, and import state", () => {
    const recovery: JobCreateWorkflow = {
      tag: "not-tracked",
      attempt: ATTEMPT,
      uncertainty: { cause: "timeout", message: "Unknown." }
    };
    expect(jobCreatePanelModel(input(recovery))).toMatchObject({
      recoveryOrigin: "https://api.example.test",
      recoveryOriginMatches: true,
      recoveryActorMatches: true,
      canResumeTracking: true
    });
    expect(jobCreatePanelModel(input(recovery, {
      apiOrigin: "https://other.example.test",
      currentPrincipalRef: principalRef("principal:other"),
      credentialImportOpen: true
    }))).toMatchObject({
      recoveryOriginMatches: false,
      recoveryActorMatches: false,
      canResumeTracking: false
    });
  });

  it("projects retry command labels", () => {
    const rejected: JobCreateWorkflow = {
      tag: "signing",
      attempt: ATTEMPT,
      resume: { tag: "rejected", rejection: { httpStatus: 409, title: "Conflict" } }
    };
    const unconfirmed: JobCreateWorkflow = {
      tag: "awaiting-confirmation",
      attempt: ATTEMPT,
      resume: { tag: "unconfirmed", uncertainty: { cause: "timeout", message: "Unknown." } }
    };
    expect(jobCreatePanelModel(input(rejected)).busyCommand)
      .toBe("Try same submission again");
    expect(jobCreatePanelModel(input(unconfirmed)).busyCommand)
      .toBe("Retry same submission");
  });

  it("admits opening only a committed Job in the rendered Project", () => {
    expect(jobCreatePanelModel(input(COMMITTED)).openCreatedJobAllowed).toBe(true);
    expect(jobCreatePanelModel(input(COMMITTED, {
      currentProjectRef: OTHER_PROJECT
    })).openCreatedJobAllowed).toBe(false);
  });

  it("freezes the outer presentation model", () => {
    expect(Object.isFrozen(jobCreatePanelModel(input()))).toBe(true);
  });
});
