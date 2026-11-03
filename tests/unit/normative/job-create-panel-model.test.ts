import { describe, expect, it } from "vitest";

import {
  JOB_CREATE_RESPONSE_SCHEMA_ID
} from "../../../src/api/job-create";
import { requireJobDescription } from "../../../src/api/job-description";
import { requireJobRef } from "../../../src/api/job-ref";
import { requireOperationRef } from "../../../src/api/operation-ref";
import { requireSha256Fingerprint } from "../../../src/api/sha256-fingerprint";
import {
  jobCreatePanelModel,
  jobCreateStartView,
  type JobCreatePanelModelInput
} from "../../../src/features/workspace/job-create-panel-model";
import {
  jobCreateRetryBlockedMessage,
  jobCreateRetryDecision,
  editableJobCreateDraft,
  type JobCreateWorkflow,
  type PreparedJobCreateAttempt
} from "../../../src/features/workspace/job-create-workflow";
import { analysisKindRef, principalRef, projectRef } from "../helpers/public-api-refs";
import { testJobSpecification } from "../helpers/job-specification";

const ACTOR = principalRef("principal:one");
const PROJECT = projectRef("project:alpha");
const OTHER_PROJECT = projectRef("project:other");
const OPERATION = requireOperationRef("test operation", "operation:one");
const ANALYSIS_KIND = analysisKindRef("nmr");
const JOB = requireJobRef("server Job", "job:server-assigned");
const DESCRIPTION = requireJobDescription("test description", "Proton calculation");
const SPECIFICATION = testJobSpecification("1H NMR");
const ATTEMPT: PreparedJobCreateAttempt = Object.freeze({
  actorRef: ACTOR,
  analysisKindSelection: Object.freeze({ ref: ANALYSIS_KIND }),
  draft: Object.freeze({
    identity: Object.freeze({ operationRef: OPERATION }),
    analysisKindRef: ANALYSIS_KIND,
    description: DESCRIPTION,
    specification: SPECIFICATION
  }),
  projectRef: PROJECT,
  body: "{}",
  url: "https://api.example.test/v1/jobs"
});
const COMMITTED: Extract<JobCreateWorkflow, { tag: "committed" }> = {
  tag: "committed",
  jobRead: { status: "pending" },
  attempt: ATTEMPT,
  httpStatus: 201,
  response: {
    schemaId: JOB_CREATE_RESPONSE_SCHEMA_ID,
    submitterRef: ACTOR,
    analysisKindRef: ANALYSIS_KIND,
    createdAt: "2026-08-02T00:00:00Z",
    jobRef: JOB,
    operationRef: OPERATION,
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
  workflow: JobCreateWorkflow,
  changes: Partial<JobCreatePanelModelInput> = {}
): JobCreatePanelModelInput {
  return {
    workflow,
    retry: { status: "unavailable" },
    start: { status: "ready" },
    selectedProjectRef: PROJECT,
    currentProjectRef: PROJECT,
    ...changes
  };
}

describe("Job-create panel model", () => {
  it("projects operation-only submission identity before a Job exists", () => {
    const workflow: JobCreateWorkflow = {
      tag: "editing",
      draft: editableJobCreateDraft(ATTEMPT.draft)
    };
    const model = jobCreatePanelModel(input(workflow));

    expect(model.draft).toMatchObject({
      displayedProjectRef: PROJECT,
      analysisKindRef: ANALYSIS_KIND,
      operationRef: OPERATION,
      locked: false
    });
    expect("jobRef" in model.draft).toBe(false);
    expect(model.mode.kind).toBe("editing");
  });

  it("projects blocked create admission as an editing status", () => {
    const workflow: JobCreateWorkflow = {
      tag: "editing",
      draft: editableJobCreateDraft(ATTEMPT.draft),
      issue: {
        kind: "operation",
        message: "Preparation failed. No request was sent."
      }
    };
    const model = jobCreatePanelModel(input(workflow, {
      start: jobCreateStartView({
        status: "blocked",
        reason: "project-required"
      })
    }));

    expect(model.mode).toEqual({
      kind: "editing",
      start: {
        status: "blocked",
        reason: "project-required"
      },
      issue: {
        kind: "operation",
        message: "Preparation failed. No request was sent."
      }
    });
  });

  it("offers only exact retry for an unconfirmed submission", () => {
    const workflow: Extract<JobCreateWorkflow, { tag: "unconfirmed" }> = {
      tag: "unconfirmed",
      attempt: ATTEMPT,
      uncertainty: { cause: "network-error", message: "Outcome unknown." }
    };
    const model = jobCreatePanelModel(input(workflow, {
      retry: { status: "ready", workflow }
    }));

    expect(model.mode).toMatchObject({
      kind: "unconfirmed",
      recovery: { canRetrySubmission: true }
    });
    expect(model.draft.locked).toBe(true);
  });

  it("blocks exact retry when current authority differs", () => {
    const workflow: Extract<JobCreateWorkflow, { tag: "unconfirmed" }> = {
      tag: "unconfirmed",
      attempt: ATTEMPT,
      uncertainty: { cause: "network-error", message: "Outcome unknown." }
    };
    const model = jobCreatePanelModel(input(workflow, {
      retry: { status: "blocked", reason: "actor", workflow }
    }));

    expect(model.mode).toMatchObject({
      kind: "unconfirmed",
      recovery: {
        outcomeMessage: "Outcome unknown.",
        retryBlockedMessage:
          `Select or add ${ACTOR} to retry the preserved submission.`,
        canRetrySubmission: false
      },
      focusStatus: true
    });
  });

  it("does not offer retry when preserved API-origin information is invalid", () => {
    const workflow: Extract<JobCreateWorkflow, { tag: "unconfirmed" }> = {
      tag: "unconfirmed",
      attempt: { ...ATTEMPT, url: "not-a-url" },
      uncertainty: { cause: "network-error", message: "Outcome unknown." }
    };
    const retry = jobCreateRetryDecision(workflow, {
      apiOrigin: "https://api.example.test",
      actorRef: ACTOR,
      credentialImportRunning: false
    });
    if (retry.status !== "blocked") throw new Error("Expected blocked retry.");
    const invalidMessage = jobCreateRetryBlockedMessage(retry);
    const model = jobCreatePanelModel(input(workflow, { retry }));

    expect(model.mode).toMatchObject({
      kind: "unconfirmed",
      recovery: {
        outcomeMessage: invalidMessage,
        retryBlockedMessage: undefined,
        canRetrySubmission: false
      },
      focusStatus: true
    });
  });

  it("projects the server-assigned Job only after commit", () => {
    const model = jobCreatePanelModel(input(COMMITTED));
    expect(model.mode).toMatchObject({
      kind: "committed",
      committedReadAllowed: true,
      result: {
        httpStatus: 201,
        replayed: false,
        jobRef: JOB,
        projectRef: PROJECT,
        analysisKindRef: ANALYSIS_KIND
      }
    });
    expect("statusMessage" in model.mode).toBe(false);
    expect(jobCreatePanelModel(input({
      ...COMMITTED,
      jobRead: { status: "succeeded" }
    })).mode).toMatchObject({
      kind: "committed",
      committedReadAllowed: true
    });
    expect(jobCreatePanelModel(input(COMMITTED, {
      currentProjectRef: OTHER_PROJECT
    })).mode).toMatchObject({
      kind: "committed",
      committedReadAllowed: false
    });
  });

  it("projects a rejected exact retry independently from starting a different submission", () => {
    const workflow: Extract<JobCreateWorkflow, { tag: "rejected" }> = {
      tag: "rejected",
      attempt: ATTEMPT,
      rejection: { httpStatus: 409, title: "Conflict" }
    };
    expect(jobCreatePanelModel(input(workflow, {
      retry: { status: "ready", workflow }
    })).mode).toMatchObject({
      kind: "rejected",
      retryAllowed: true
    });
  });
});
