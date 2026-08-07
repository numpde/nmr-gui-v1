import { describe, expect, it, vi } from "vitest";
import {
  JOB_CREATE_RESPONSE_SCHEMA_ID,
  JOB_READ_RESPONSE_SCHEMA_ID
} from "../../../src/api/contract";
import type { JobCreateResult } from "../../../src/api/job-create";
import type { JobReadSuccess } from "../../../src/api/job-read";
import { requireJobDescription } from "../../../src/api/job-description";
import { requireJobRef } from "../../../src/api/job-ref";
import { requireOperationRef } from "../../../src/api/operation-ref";
import { requirePrincipalRef } from "../../../src/api/principal-ref";
import { requireSha256Fingerprint } from "../../../src/api/sha256-fingerprint";
import { analysisKindRef, projectRef } from "../helpers/public-api-refs";
import { testJobSpecification } from "../helpers/job-specification";
import {
  createJobCreateController,
  type JobCreateController,
  type JobCreateControllerState
} from "../../../src/features/workspace/job-create-controller";
import {
  createJobCreateWorkflow,
  type JobCreateWorkflow,
  type PreparedJobCreateAttempt
} from "../../../src/features/workspace/job-create-workflow";

const DRAFT = {
  identity: {
    jobRef: requireJobRef("test Job reference", "job:one"),
    operationRef: requireOperationRef("test operation reference", "operation:one")
  },
  analysisKindRef: analysisKindRef("nmr"),
  description: requireJobDescription("test description", "Proton reference calculation"),
  specification: "1H NMR: delta 7.45 (m, 5H)"
} as const;
const ACTOR_REF = requirePrincipalRef("test principal reference", "principal:one");
const ATTEMPT: PreparedJobCreateAttempt = Object.freeze({
  actorRef: ACTOR_REF,
  draft: Object.freeze({ ...DRAFT, specification: testJobSpecification(DRAFT.specification) }),
  projectRef: projectRef("project:alpha"),
  body: JSON.stringify({ job_ref: "job:one", operation_ref: "operation:one" }),
  url: "https://api.example.test/v1/jobs"
});
const IDENTITY = {
  jobRef: requireJobRef("next Job reference", "job:next"),
  operationRef: requireOperationRef("next operation reference", "operation:next")
};

function editing(): Extract<JobCreateWorkflow, { tag: "editing" }> {
  return createJobCreateWorkflow(DRAFT);
}

function controllerWith(workflow: JobCreateWorkflow = editing()): JobCreateController {
  return createJobCreateController({ workflow, observation: { status: "idle" } });
}

function currentEditing(controller: JobCreateController) {
  const workflow = controller.read().workflow;
  if (workflow.tag !== "editing") throw new Error("Expected editing workflow.");
  return workflow;
}

function startSubmission(controller: JobCreateController) {
  const signing = controller.beginSigning(currentEditing(controller), ATTEMPT);
  if (signing === undefined) throw new Error("Expected signing workflow.");
  const awaiting = controller.recordHandoff(signing);
  if (awaiting === undefined) throw new Error("Expected awaiting workflow.");
  return { signing, awaiting };
}

function committedResult(): Extract<JobCreateResult, { status: "committed" }> {
  return {
    status: "committed",
    httpStatus: 201,
    response: {
      schemaId: JOB_CREATE_RESPONSE_SCHEMA_ID,
      submitterRef: ACTOR_REF,
      analysisKindRef: ATTEMPT.draft.analysisKindRef,
      createdAt: "2026-07-15T00:00:00Z",
      jobRef: ATTEMPT.draft.identity.jobRef,
      operationRef: ATTEMPT.draft.identity.operationRef,
      projectRef: ATTEMPT.projectRef,
      replayed: false,
      requestFingerprint: requireSha256Fingerprint("request", `sha256:${"a".repeat(64)}`),
      specificationFingerprint: requireSha256Fingerprint("specification", `sha256:${"b".repeat(64)}`)
    }
  };
}

const readResponse: JobReadSuccess = {
  schemaId: JOB_READ_RESPONSE_SCHEMA_ID,
  specification: ATTEMPT.draft.specification,
  job: {
    submitterRef: ACTOR_REF,
    analysisKindRef: ATTEMPT.draft.analysisKindRef,
    createdAt: "2026-07-15T00:00:00Z",
    description: DRAFT.description,
    jobRef: ATTEMPT.draft.identity.jobRef,
    operationRef: ATTEMPT.draft.identity.operationRef,
    projectRef: ATTEMPT.projectRef,
    requestFingerprint: requireSha256Fingerprint("request", `sha256:${"a".repeat(64)}`),
    specificationFingerprint: requireSha256Fingerprint("specification", `sha256:${"b".repeat(64)}`),
    state: "submitted"
  }
};
const OBSERVATION_CONTEXT = {
  apiOrigin: "https://api.example.test",
  actorRef: ACTOR_REF,
  credentialImportOpen: false,
  credentialReady: true
};
const RETRY_CONTEXT = {
  apiOrigin: "https://api.example.test",
  actorRef: ACTOR_REF,
  credentialImportOpen: false
};

function unconfirmedController() {
  const controller = controllerWith();
  const { awaiting } = startSubmission(controller);
  const unconfirmed = controller.stopWaiting(awaiting);
  if (unconfirmed === undefined) throw new Error("Expected unconfirmed workflow.");
  return { controller, unconfirmed };
}

function expectSharedRecoveryAttempt(controller: JobCreateController) {
  const current = controller.read();
  if (
    (current.workflow.tag !== "unconfirmed" && current.workflow.tag !== "not-tracked") ||
    current.observation.status === "idle"
  ) {
    throw new Error("Expected a recovery workflow and observation.");
  }
  expect(current.workflow.attempt).toBe(current.observation.attempt);
  expect(Object.isFrozen(current.workflow.attempt)).toBe(true);
  expect(Object.isFrozen(current.workflow.attempt.draft)).toBe(true);
  expect(Object.isFrozen(current.workflow.attempt.draft.identity)).toBe(true);
  expect(Object.isFrozen(current.observation.attempt)).toBe(true);
}

describe("Job-create controller", () => {
  it("exposes only read, subscribe, and semantic operations", () => {
    const controller = createJobCreateController();
    expect(controller).not.toHaveProperty("publish");
    expect(controller).not.toHaveProperty("revise");
    expect(controller).not.toHaveProperty("cancelObservation");
  });

  it("rejects active and incoherent initial state", () => {
    const active = (workflow: JobCreateWorkflow): JobCreateControllerState => ({
      workflow,
      observation: { status: "idle" }
    });
    expect(() => createJobCreateController(active({ tag: "signing", attempt: ATTEMPT, resume: { tag: "editing" } }))).toThrow("active signing");
    expect(() => createJobCreateController(active({ tag: "awaiting-confirmation", attempt: ATTEMPT, resume: { tag: "editing" } }))).toThrow("active awaiting-confirmation");
    expect(() => createJobCreateController({ workflow: editing(), observation: { status: "running", attempt: ATTEMPT } })).toThrow("running observation");
    expect(() => createJobCreateController({ workflow: editing(), observation: { status: "failure", attempt: ATTEMPT, message: "foreign" } })).toThrow("does not belong");
  });

  it("binds exact draft edits, rejected edits, and scope changes", () => {
    const controller = controllerWith();
    const candidate = currentEditing(controller);
    const edited = controller.editUserDraft(candidate, { description: DRAFT.description }, () => IDENTITY);
    expect(edited).toBe(controller.read().workflow);
    expect(edited?.draft.identity).toEqual(DRAFT.identity);
    expect(Object.isFrozen(edited?.draft.identity)).toBe(true);
    const rejectedController = controllerWith({
      tag: "rejected", attempt: ATTEMPT,
      rejection: { httpStatus: 409, title: "Conflict" }
    });
    const rejected = rejectedController.read().workflow;
    if (rejected.tag !== "rejected") throw new Error("Expected rejected workflow.");
    const reopened = rejectedController.editUserDraft(rejected, { specification: "new" }, () => IDENTITY);
    expect(reopened?.draft.identity).toEqual(IDENTITY);
    expect(Object.isFrozen(reopened?.draft.identity)).toBe(true);
    const stale = { ...candidate };
    expect(controller.editUserDraft(stale, { description: "stale" }, () => IDENTITY)).toBeUndefined();
    expect(controller.setAnalysisKind(edited!, null, () => IDENTITY)?.tag).toBe("editing");
  });

  it("owns initial signing, handoff, settlement, and freezes published state", () => {
    const controller = controllerWith();
    const { signing, awaiting } = startSubmission(controller);
    expect(Object.isFrozen(signing)).toBe(true);
    expect(Object.isFrozen(signing.attempt)).toBe(true);
    const committed = controller.recordSettled(awaiting, committedResult());
    expect(committed).toBe(controller.read().workflow);
    expect(committed?.tag).toBe("committed");
    expect(controller.recordHandoff(signing)).toBeUndefined();
  });

  it("rejects mismatched prepared drafts and supports exact retry", () => {
    const controller = controllerWith();
    const mismatched = controller.beginSigning(currentEditing(controller), {
      ...ATTEMPT,
      draft: { ...ATTEMPT.draft, description: "different" }
    });
    expect(mismatched).toBeUndefined();
    const { controller: recoveryController, unconfirmed } = unconfirmedController();
    const retry = recoveryController.beginRetry(unconfirmed, RETRY_CONTEXT);
    expect(retry?.resume.tag).toBe("unconfirmed");
    expect(recoveryController.beginRetry(unconfirmed, {
      ...RETRY_CONTEXT,
      apiOrigin: "https://other.example.test"
    })).toBeUndefined();
  });

  it("constructs signing failures and keeps retry uncertainty", () => {
    const initial = controllerWith();
    const signing = initial.beginSigning(currentEditing(initial), ATTEMPT)!;
    expect(initial.recordSigningFailure(signing, "failed")).toMatchObject({ tag: "editing" });
    const { controller, unconfirmed } = unconfirmedController();
    const retry = controller.beginRetry(unconfirmed, RETRY_CONTEXT)!;
    expect(controller.recordSigningFailure(retry, "retry failed")).toMatchObject({ tag: "unconfirmed" });
  });

  it("rejects stale lifecycle candidates without notification", () => {
    const controller = controllerWith();
    const { signing, awaiting } = startSubmission(controller);
    const listener = vi.fn();
    const release = controller.subscribe(listener);
    expect(controller.recordHandoff({ ...signing })).toBeUndefined();
    expect(controller.recordPortFailure({ ...awaiting }, "late")).toBeUndefined();
    expect(controller.recordSettled({ ...awaiting }, committedResult())).toBeUndefined();
    expect(listener).not.toHaveBeenCalled();
    release();
  });

  it("owns observation exactly and reconciles success/failure", () => {
    const { controller } = unconfirmedController();
    const workflowBeforeObservation = controller.read().workflow;
    const decision = controller.observationDecision(OBSERVATION_CONTEXT);
    if (decision.status !== "ready") throw new Error("Expected ready observation.");
    const running = controller.beginObservation(decision, OBSERVATION_CONTEXT);
    expect(running).toBe(controller.read().observation);
    expect(running && controller.ownsObservation(running)).toBe(true);
    expect(controller.read().workflow).toBe(workflowBeforeObservation);
    expectSharedRecoveryAttempt(controller);
    expect(controller.beginObservation(decision, OBSERVATION_CONTEXT)).toBeUndefined();
    const notVisible = controller.recordObservationFailure(running!, {
      httpStatus: 404,
      message: "late"
    });
    expect(notVisible).toBe(controller.read().observation);
    expect(Object.isFrozen(controller.read())).toBe(true);
    expect(Object.isFrozen(controller.read().workflow)).toBe(true);
    expect(Object.isFrozen(controller.read().observation)).toBe(true);
    expect(controller.read().workflow).toBe(workflowBeforeObservation);
    expectSharedRecoveryAttempt(controller);
    const reconstructed = createJobCreateController(structuredClone(controller.read()));
    expectSharedRecoveryAttempt(reconstructed);
    const reconstructedDecision = reconstructed.observationDecision(OBSERVATION_CONTEXT);
    if (reconstructedDecision.status !== "ready") {
      throw new Error("Expected reconstructed observation to remain ready.");
    }
    const reconstructedRunning = reconstructed.beginObservation(
      reconstructedDecision,
      OBSERVATION_CONTEXT
    );
    expect(reconstructedRunning).toBeDefined();
    expectSharedRecoveryAttempt(reconstructed);
    expect(controller.recordObservationSuccess(running!, readResponse)).toBeUndefined();
    expect(controller.ownsObservation(running!)).toBe(false);
  });

  it("pauses, resumes, and starts a different submission through exact candidates", () => {
    const { controller, unconfirmed } = unconfirmedController();
    const notTracked = controller.stopTracking(unconfirmed)!;
    expect(controller.resumeTracking(notTracked, RETRY_CONTEXT)?.tag).toBe("unconfirmed");
    const resumed = controller.read().workflow;
    if (resumed.tag !== "unconfirmed") throw new Error("Expected resumed recovery.");
    const stopped = controller.stopTracking(resumed)!;
    expect(controller.startDifferent(stopped, IDENTITY)?.tag).toBe("editing");
  });

  it("resets context idempotently when no state changes", () => {
    const controller = createJobCreateController();
    const listener = vi.fn();
    const release = controller.subscribe(listener);
    const reset = controller.resetForContext("origin-change", () => IDENTITY);
    expect(reset).toBe(controller.read());
    expect(listener).not.toHaveBeenCalled();
    release();
  });
});
