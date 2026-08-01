import { describe, expect, it } from "vitest";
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
  type JobCreateController
} from "../../../src/features/workspace/job-create-controller";
import {
  beginJobCreateSigning,
  createJobCreateWorkflow,
  retryJobCreateUnchanged,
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

const ATTEMPT: PreparedJobCreateAttempt = {
  actorRef: ACTOR_REF,
  draft: {
    ...DRAFT,
    specification: testJobSpecification(DRAFT.specification)
  },
  projectRef: projectRef("project:alpha"),
  body: JSON.stringify({
    job_ref: DRAFT.identity.jobRef,
    operation_ref: DRAFT.identity.operationRef,
    project_ref: "project:alpha",
    analysis_kind_ref: DRAFT.analysisKindRef,
    description: DRAFT.description,
    specification: DRAFT.specification
  }),
  url: "https://api.example.test/v1/jobs"
};

const editing = () => createJobCreateWorkflow(DRAFT);

function controllerWith(workflow: JobCreateWorkflow = editing()): JobCreateController {
  return createJobCreateController({ workflow, observation: { status: "idle" } });
}

function startSubmission(controller: JobCreateController) {
  const signing = beginJobCreateSigning(controller.read().workflow, ATTEMPT);
  expect(controller.startSigning(signing)).toBe(signing);
  const awaiting = controller.recordHandoff(signing);
  expect(awaiting?.tag).toBe("awaiting-confirmation");
  return { signing, awaiting: awaiting! };
}

function committedResult(): Extract<JobCreateResult, { status: "committed" }> {
  return {
    status: "committed" as const,
    httpStatus: 201 as const,
    response: {
      schemaId: JOB_CREATE_RESPONSE_SCHEMA_ID,
      actorRef: ACTOR_REF,
      analysisKindRef: ATTEMPT.draft.analysisKindRef,
      createdAt: "2026-07-15T00:00:00Z",
      jobRef: ATTEMPT.draft.identity.jobRef,
      operationRef: ATTEMPT.draft.identity.operationRef,
      projectRef: ATTEMPT.projectRef,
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
}

const readResponse: JobReadSuccess = {
  schemaId: JOB_READ_RESPONSE_SCHEMA_ID,
  specification: ATTEMPT.draft.specification,
  job: {
    actorRef: ACTOR_REF,
    analysisKindRef: ATTEMPT.draft.analysisKindRef,
    createdAt: "2026-07-15T00:00:00Z",
    description: DRAFT.description,
    jobRef: ATTEMPT.draft.identity.jobRef,
    operationRef: ATTEMPT.draft.identity.operationRef,
    projectRef: ATTEMPT.projectRef,
    requestFingerprint: requireSha256Fingerprint(
      "request fingerprint",
      `sha256:${"a".repeat(64)}`
    ),
    specificationFingerprint: requireSha256Fingerprint(
      "specification fingerprint",
      `sha256:${"b".repeat(64)}`
    ),
    state: "submitted" as const
  }
};

const OBSERVATION_CONTEXT = {
  apiOrigin: "https://api.example.test",
  actorRef: ACTOR_REF,
  credentialImportOpen: false,
  credentialReady: true
};

function readyObservation(controller: JobCreateController) {
  const decision = controller.observationDecision(OBSERVATION_CONTEXT);
  if (decision.status !== "ready") {
    throw new Error("Expected a ready observation decision.");
  }
  return decision;
}

function unconfirmedController() {
  const controller = controllerWith();
  const { awaiting } = startSubmission(controller);
  const unconfirmed = controller.stopWaiting(awaiting);
  expect(unconfirmed?.tag).toBe("unconfirmed");
  return { controller, unconfirmed: unconfirmed! };
}

describe("Job-create controller", () => {
  it("edits the draft and allocates identity through the controller", () => {
    const controller = createJobCreateController();
    const identity = {
      jobRef: requireJobRef("next Job reference", "job:allocated"),
      operationRef: requireOperationRef("next operation reference", "operation:allocated")
    };
    controller.editDraft({ description: DRAFT.description }, () => identity);
    const next = controller.ensureIdentity(() => identity);
    expect(next?.tag).toBe("editing");
    expect(controller.read().workflow).toMatchObject({
      tag: "editing",
      draft: { identity, description: DRAFT.description }
    });
  });

  it("admits exact initial signing, handoff, and committed settlement", () => {
    const controller = controllerWith();
    const { signing, awaiting } = startSubmission(controller);
    const committed = controller.recordSettled(awaiting, committedResult());
    expect(committed?.tag).toBe("committed");
    expect(controller.read()).toEqual({
      workflow: committed,
      observation: { status: "idle" }
    });
    expect(controller.recordHandoff(signing)).toBeUndefined();
  });

  it("keeps earlier uncertainty when retry settlement is not confirmed", () => {
    const { controller, unconfirmed } = unconfirmedController();
    const retry = retryJobCreateUnchanged(unconfirmed);
    expect(controller.startSigning(retry)).toBe(retry);
    const awaiting = controller.recordHandoff(retry)!;
    const settled = controller.recordSettled(awaiting, {
      status: "unconfirmed",
      cause: "timeout",
      message: "retry timed out"
    });
    expect(settled).toMatchObject({
      tag: "unconfirmed",
      uncertainty: unconfirmed.uncertainty
    });
  });

  it("rejects stale pre-handoff, handoff, port-failure, and settlement events", () => {
    const controller = controllerWith();
    const staleSigning = beginJobCreateSigning(editing(), ATTEMPT);
    const current = startSubmission(controller);
    const staleAwaiting = { ...current.awaiting };
    const before = controller.read();
    expect(controller.endBeforeHandoff(staleSigning, editing())).toBeUndefined();
    expect(controller.recordHandoff(staleSigning)).toBeUndefined();
    expect(controller.recordPortFailure(staleAwaiting, "late")).toBeUndefined();
    expect(controller.recordSettled(staleAwaiting, committedResult())).toBeUndefined();
    expect(controller.read()).toBe(before);
  });

  it("stops waiting only for the exact active request", () => {
    const controller = controllerWith();
    const current = startSubmission(controller);
    const stale = { ...current.awaiting };
    expect(controller.stopWaiting(stale)).toBeUndefined();
    expect(controller.stopWaiting(current.awaiting)?.tag).toBe("unconfirmed");
  });

  it("resets an active handoff to uncertainty and idle observation atomically", () => {
    const controller = controllerWith();
    const { awaiting } = startSubmission(controller);
    let identityFactoryCalls = 0;
    const nextIdentity = {
      jobRef: requireJobRef("next Job reference", "job:next"),
      operationRef: requireOperationRef("next operation reference", "operation:next")
    };
    let notifications = 0;
    controller.subscribe(() => { notifications += 1; });
    const reset = controller.resetForContext("origin-change", () => {
      identityFactoryCalls += 1;
      return nextIdentity;
    });
    expect(notifications).toBe(1);
    expect(reset).toMatchObject({
      workflow: { tag: "unconfirmed" },
      observation: { status: "idle" }
    });
    expect(reset.workflow).not.toBe(awaiting);
    expect(identityFactoryCalls).toBe(0);
    expect(reset.workflow).toMatchObject({ attempt: { draft: { identity: DRAFT.identity } } });
  });

  it("clears an existing observation atomically when retry signing starts", () => {
    const { controller, unconfirmed } = unconfirmedController();
    controller.beginObservation(readyObservation(controller));
    expect(controller.read().observation.status).toBe("running");
    const retry = retryJobCreateUnchanged(unconfirmed);
    controller.startSigning(retry);
    expect(controller.read().observation).toEqual({ status: "idle" });
  });

  it("starts observation only from an exact ready decision", () => {
    const { controller } = unconfirmedController();
    const blocked = controller.observationDecision({
      apiOrigin: "https://other.example.test",
      actorRef: ACTOR_REF,
      credentialImportOpen: false,
      credentialReady: true
    });
    expect(blocked.status).toBe("blocked");
    if (blocked.status !== "blocked") throw new Error("Expected blocked observation decision.");
    expect(controller.beginObservation({
      status: "ready",
      attempt: { ...blocked.attempt, body: `${blocked.attempt.body} stale` }
    })).toBeUndefined();
    expect(controller.beginObservation(readyObservation(controller))?.status).toBe("running");
  });

  it("ignores stale observation settlement", () => {
    const { controller } = unconfirmedController();
    const running = controller.beginObservation(readyObservation(controller))!;
    controller.recordObservationFailure(running, { message: "not yet" });
    const before = controller.read();
    expect(controller.recordObservationSuccess(running, readResponse)).toBeUndefined();
    expect(controller.read()).toBe(before);
  });

  it("atomically reconciles a successful observation and clears observation state", () => {
    const { controller } = unconfirmedController();
    const running = controller.beginObservation(readyObservation(controller))!;
    const observed = controller.recordObservationSuccess(running, readResponse);
    expect(observed?.tag).toBe("observed");
    expect(controller.read().observation).toEqual({ status: "idle" });
  });

  it("stopping tracking and starting a different submission clear observation", () => {
    const { controller, unconfirmed } = unconfirmedController();
    controller.beginObservation(readyObservation(controller));
    const notTracked = controller.stopTracking(unconfirmed)!;
    expect(controller.read().observation).toEqual({ status: "idle" });
    const different = controller.startDifferent(notTracked, {
      jobRef: requireJobRef("different Job reference", "job:different"),
      operationRef: requireOperationRef("different operation reference", "operation:different")
    });
    expect(different?.tag).toBe("editing");
    expect(controller.read().observation).toEqual({ status: "idle" });
  });

  it("does not notify subscribers for stale operations", () => {
    const controller = controllerWith();
    const signing = beginJobCreateSigning(editing(), ATTEMPT);
    let notifications = 0;
    controller.subscribe(() => { notifications += 1; });
    expect(controller.recordHandoff(signing)).toBeUndefined();
    expect(controller.endBeforeHandoff(signing, editing())).toBeUndefined();
    expect(notifications).toBe(0);
  });
});
