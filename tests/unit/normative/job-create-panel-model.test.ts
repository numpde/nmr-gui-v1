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
    submitterRef: ACTOR,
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
const SNAPSHOT = {
  submitterRef: ACTOR,
  analysisKindRef: ATTEMPT.draft.analysisKindRef,
  createdAt: "2026-08-02T00:00:00Z",
  description: DRAFT.description,
  jobRef: ATTEMPT.draft.identity.jobRef,
  operationRef: ATTEMPT.draft.identity.operationRef,
  projectRef: PROJECT,
  requestFingerprint: COMMITTED.response.requestFingerprint,
  specificationFingerprint: COMMITTED.response.specificationFingerprint,
  state: "submitted" as const
};

function input(
  workflow: JobCreateWorkflow = { tag: "editing", draft: DRAFT },
  changes: Partial<JobCreatePanelModelInput> = {}
): JobCreatePanelModelInput {
  return {
    workflow,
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
      draft: {
        displayedProjectRef: PROJECT,
        locked: false
      },
      mode: { kind: "editing" }
    });
    expect(jobCreatePanelModel(input({
      tag: "signing",
      attempt: ATTEMPT,
      resume: { tag: "editing" }
    }))).toMatchObject({
      draft: {
        displayedProjectRef: PROJECT,
        locked: true
      },
      mode: {
        kind: "signing",
        busyCommand: "Create job"
      }
    });
  });

  it("keeps only editing and rejected drafts editable", () => {
    const rejected: JobCreateWorkflow = {
      tag: "rejected",
      attempt: ATTEMPT,
      rejection: { httpStatus: 409, title: "Conflict" }
    };
    expect(jobCreatePanelModel(input(rejected)).draft.locked).toBe(false);
    for (const workflow of [
      { tag: "signing", attempt: ATTEMPT, resume: { tag: "editing" } },
      {
        tag: "awaiting-confirmation",
        attempt: ATTEMPT,
        resume: { tag: "editing" }
      },
      {
        tag: "unconfirmed",
        attempt: ATTEMPT,
        uncertainty: { cause: "timeout", message: "Unknown." }
      },
      {
        tag: "not-tracked",
        attempt: ATTEMPT,
        uncertainty: { cause: "timeout", message: "Unknown." }
      },
      COMMITTED,
      { tag: "observed", attempt: ATTEMPT, snapshot: SNAPSHOT },
      { tag: "collision", attempt: ATTEMPT, snapshot: SNAPSHOT }
    ] satisfies readonly JobCreateWorkflow[]) {
      expect(jobCreatePanelModel(input(workflow)).draft.locked).toBe(true);
    }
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
    })).mode).toMatchObject({ statusMessage: message });
  });

  it("gives retry blocking precedence over start and workflow messages", () => {
    const rejected: JobCreateWorkflow = {
      tag: "rejected",
      attempt: ATTEMPT,
      rejection: { httpStatus: 409, title: "Conflict" }
    };
    expect(jobCreatePanelModel(input(rejected, {
      retry: { status: "blocked", reason: "credential-import", workflow: rejected }
    })).mode).toMatchObject({
      statusMessage:
        "Not accepted (409): Conflict — Finish or cancel credential replacement before retrying."
    });
  });

  it("projects running, blocked, not-visible, and failed observation messages", () => {
    const recovery: Extract<JobCreateWorkflow, { tag: "unconfirmed" }> = {
      tag: "unconfirmed",
      attempt: ATTEMPT,
      uncertainty: { cause: "timeout", message: "Submission is unknown." }
    };
    const running = jobCreatePanelModel(input(recovery, {
      observation: { status: "running", attempt: ATTEMPT }
    }));
    expect(running.mode).toMatchObject({
      recovery: {
        observationStatus:
          "Checking whether the Job exists. No submission will be sent."
      }
    });
    expect(jobCreatePanelModel(input(recovery, {
      observationDecision: {
        status: "blocked",
        reason: "credential-import",
        attempt: ATTEMPT
      }
    })).mode).toMatchObject({
      recovery: {
        observationStatus:
          "Finish or cancel credential replacement before checking whether the Job was created."
      }
    });
    expect(jobCreatePanelModel(input(recovery, {
      observation: {
        status: "not-visible",
        attempt: ATTEMPT,
        httpStatus: 404,
        message: "Observation failed."
      }
    })).mode).toMatchObject({
      recovery: { observationStatus: "Observation failed." }
    });
    expect(jobCreatePanelModel(input(recovery, {
      observation: {
        status: "failure",
        attempt: ATTEMPT,
        message: "Observation failed."
      }
    })).mode).toMatchObject({
      recovery: { observationStatus: "Observation failed." }
    });
  });

  it("correlates not-tracked recovery with origin, actor, and import state", () => {
    const recovery: JobCreateWorkflow = {
      tag: "not-tracked",
      attempt: ATTEMPT,
      uncertainty: { cause: "timeout", message: "Unknown." }
    };
    expect(jobCreatePanelModel(input(recovery)).mode).toMatchObject({
      recoveryOrigin: {
        status: "valid",
        origin: "https://api.example.test"
      },
      originMatches: true,
      actorMatches: true,
      canResumeTracking: true
    });
    expect(jobCreatePanelModel(input(recovery, {
      apiOrigin: "https://other.example.test",
      currentPrincipalRef: principalRef("principal:other"),
      credentialImportOpen: true
    })).mode).toMatchObject({
      originMatches: false,
      actorMatches: false,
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
    expect(jobCreatePanelModel(input(rejected)).mode)
      .toMatchObject({ busyCommand: "Try same submission again" });
    expect(jobCreatePanelModel(input(unconfirmed)).mode)
      .toMatchObject({ busyCommand: "Retry same submission" });
  });

  it("admits opening only a committed Job in the rendered Project", () => {
    expect(jobCreatePanelModel(input(COMMITTED)).mode)
      .toMatchObject({ openCreatedJobAllowed: true });
    expect(jobCreatePanelModel(input(COMMITTED, {
      currentProjectRef: OTHER_PROJECT
    })).mode).toMatchObject({ openCreatedJobAllowed: false });
  });

  it("projects every workflow into one valid view mode", () => {
    const workflows: readonly JobCreateWorkflow[] = [
      { tag: "editing", draft: DRAFT },
      { tag: "signing", attempt: ATTEMPT, resume: { tag: "editing" } },
      {
        tag: "awaiting-confirmation",
        attempt: ATTEMPT,
        resume: { tag: "editing" }
      },
      {
        tag: "unconfirmed",
        attempt: ATTEMPT,
        uncertainty: { cause: "timeout", message: "Unknown." }
      },
      {
        tag: "not-tracked",
        attempt: ATTEMPT,
        uncertainty: { cause: "timeout", message: "Unknown." }
      },
      {
        tag: "rejected",
        attempt: ATTEMPT,
        rejection: { httpStatus: 409, title: "Conflict" }
      },
      COMMITTED,
      { tag: "observed", attempt: ATTEMPT, snapshot: SNAPSHOT },
      { tag: "collision", attempt: ATTEMPT, snapshot: SNAPSHOT }
    ];
    expect(workflows.map((workflow) =>
      jobCreatePanelModel(input(workflow)).mode.kind
    )).toEqual(workflows.map((workflow) => workflow.tag));
  });

  it("turns malformed recovery URLs into a disabled detached view", () => {
    const malformedAttempt = { ...ATTEMPT, url: "not a URL" };
    const unconfirmed: Extract<JobCreateWorkflow, { tag: "unconfirmed" }> = {
      tag: "unconfirmed",
      attempt: malformedAttempt,
      uncertainty: { cause: "timeout", message: "Unknown." }
    };
    expect(jobCreatePanelModel(input(unconfirmed, {
      retry: { status: "ready", workflow: unconfirmed },
      observationDecision: { status: "ready", attempt: malformedAttempt }
    })).mode).toEqual({
      kind: "unconfirmed",
      statusMessage:
        "This preserved submission has invalid API-origin information. Start a different submission.",
      recovery: {
        statusMessage:
          "This preserved submission has invalid API-origin information. Start a different submission.",
        checking: false,
        checkPending: false,
        canRetrySubmission: false,
        observationStatus: ""
      },
      focusStatus: true
    });

    const notTracked: Extract<JobCreateWorkflow, { tag: "not-tracked" }> = {
      ...unconfirmed,
      tag: "not-tracked"
    };
    expect(jobCreatePanelModel(input(notTracked, {
      observationDecision: { status: "ready", attempt: malformedAttempt }
    })).mode).toMatchObject({
      checkBusy: false,
      checkEnabled: false,
      recoveryOrigin: { status: "invalid" },
      canResumeTracking: false
    });

    const rejected: Extract<JobCreateWorkflow, { tag: "rejected" }> = {
      tag: "rejected",
      attempt: malformedAttempt,
      rejection: { httpStatus: 409, title: "Conflict" }
    };
    expect(jobCreatePanelModel(input(rejected, {
      retry: { status: "ready", workflow: rejected }
    })).mode).toMatchObject({
      statusMessage:
        "This preserved submission has invalid API-origin information. Start a different submission.",
      retryAllowed: false,
      focusStatus: true
    });
  });

  it("returns a deeply detached and frozen presentation graph", () => {
    const unconfirmed: Extract<JobCreateWorkflow, { tag: "unconfirmed" }> = {
      tag: "unconfirmed",
      attempt: ATTEMPT,
      uncertainty: { cause: "timeout", message: "Unknown." }
    };
    const sources = [
      input(undefined, {
        start: { status: "blocked", reason: "workflow-unavailable" }
      }),
      input(unconfirmed, {
        retry: { status: "ready", workflow: unconfirmed },
        observation: {
          status: "failure",
          attempt: ATTEMPT,
          message: "Observation failed."
        }
      }),
      input({ ...unconfirmed, tag: "not-tracked" }),
      input(COMMITTED),
      input({ tag: "observed", attempt: ATTEMPT, snapshot: SNAPSHOT })
    ];
    for (const source of sources) {
      const sourceObjects = objectGraph(source);
      const projectedObjects = objectGraph(jobCreatePanelModel(source));
      for (const value of projectedObjects) {
        expect(Object.isFrozen(value)).toBe(true);
        expect(sourceObjects.has(value)).toBe(false);
        for (const key of Object.keys(value)) {
          expect(["body", "url", "attempt", "workflow", "signingKey"])
            .not.toContain(key);
        }
      }
    }
  });
});

function objectGraph(value: unknown): Set<object> {
  const result = new Set<object>();
  const visit = (candidate: unknown) => {
    if (candidate === null || typeof candidate !== "object") return;
    if (result.has(candidate)) return;
    result.add(candidate);
    for (const child of Object.values(candidate)) visit(child);
  };
  visit(value);
  return result;
}
