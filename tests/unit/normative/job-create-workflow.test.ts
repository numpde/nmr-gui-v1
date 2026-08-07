import { analysisKindRef, projectRef } from "../helpers/public-api-refs";
import { describe, expect, it } from "vitest";
import {
  JOB_CREATE_RESPONSE_SCHEMA_ID,
  JOB_READ_RESPONSE_SCHEMA_ID,
  parseJobCreateBody
} from "../../../src/api/contract";
import { requireJobDescription } from "../../../src/api/job-description";
import {
  jobSpecificationFingerprint
} from "../../../src/api/job-specification";
import { requireJobRef } from "../../../src/api/job-ref";
import { requireOperationRef } from "../../../src/api/operation-ref";
import { requirePrincipalRef } from "../../../src/api/principal-ref";
import { requireSha256Fingerprint } from "../../../src/api/sha256-fingerprint";

import {
  beginJobCreateSigning,
  committedJobCreateMatchesRead,
  createJobCreateWorkflow,
  editJobCreateDraft,
  jobCreateCanChangeScope,
  jobCreateDraft,
  jobCreateHasTabLocalRecovery,
  jobCreateLocksCredential,
  jobCreateRetryDecision,
  markJobCreateAwaitingConfirmation,
  observeJobCreateFromRead,
  recordJobCreatePortFailure,
  recordJobCreatePreHandoffFailure,
  recordJobCreateResult,
  retryJobCreateUnchanged,
  resetJobCreateForCredentialChange,
  resetJobCreateForOriginChange,
  resumeTrackingJobCreate,
  startDifferentJobCreate,
  startNewJobCreate,
  stopTrackingJobCreate,
  stopWaitingForJobCreate,
  type JobCreateDraft,
  type PreparedJobCreateAttempt
} from "../../../src/features/workspace/job-create-workflow";
import {
  admitJobCreateObservation,
  jobCreateObservationFromFailure,
  jobCreateObservationDecision,
  jobCreateOwnsRecoveryAttempt,
  runningJobCreateObservation
} from "../../../src/features/workspace/job-create-observation";
import {
  endJobCreateBeforeHandoff,
  reconcileJobCreateObservation,
  recordJobCreateHandoff,
  recordJobCreatePortFailureRuntime,
  recordJobCreateSettled,
  resetJobCreateRuntimeForContext,
  startJobCreateSigningRuntime,
  stopWaitingForJobCreateRuntime
} from "../../../src/features/workspace/job-create-runtime";
import { testJobSpecification } from "../helpers/job-specification";

const testJobRef = (value: string) => requireJobRef("test Job reference", value);
const testFingerprint = (value: string) =>
  requireSha256Fingerprint("test fingerprint", value);
const testOperationRef = (value: string) =>
  requireOperationRef("test operation reference", value);
const testPrincipalRef = (value: string) =>
  requirePrincipalRef("test principal reference", value);
const testProjectRef = (value: string) =>
  projectRef(value);
const ANALYSIS_KIND_REF = analysisKindRef("nmr");
const DESCRIPTION = requireJobDescription(
  "test Job description",
  "Proton reference calculation"
);

const DRAFT = {
  identity: {
    jobRef: testJobRef("job:one"),
    operationRef: testOperationRef("operation:one")
  },
  analysisKindRef: ANALYSIS_KIND_REF,
  description: DESCRIPTION,
  specification: "1H NMR: δ 7.45 (m, 5H)"
} satisfies JobCreateDraft;

const ATTEMPT: PreparedJobCreateAttempt = {
  actorRef: testPrincipalRef("principal:one"),
  draft: {
    ...DRAFT,
    specification: testJobSpecification(DRAFT.specification)
  },
  projectRef: testProjectRef("project:alpha"),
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

const jobRead = (
  job: Parameters<typeof observeJobCreateFromRead>[1]["job"],
  specification = DRAFT.specification
): Parameters<typeof observeJobCreateFromRead>[1] => ({
  schemaId: JOB_READ_RESPONSE_SCHEMA_ID,
  job,
  specification: testJobSpecification(specification)
});

const RETRY_CONTEXT = {
  apiOrigin: "https://api.example.test",
  actorRef: testPrincipalRef("principal:one"),
  credentialImportOpen: false
};

describe("Job-create workflow", () => {
  it("identifies only states whose exact recovery is tab-local", () => {
    const editing = createJobCreateWorkflow(DRAFT);
    const initialSigning = beginJobCreateSigning(editing, ATTEMPT);
    const awaiting = markJobCreateAwaitingConfirmation(initialSigning);
    const unconfirmed = stopWaitingForJobCreate(awaiting);

    expect(jobCreateHasTabLocalRecovery(editing)).toBe(false);
    expect(jobCreateHasTabLocalRecovery(initialSigning)).toBe(false);
    expect(jobCreateHasTabLocalRecovery(awaiting)).toBe(true);
    expect(jobCreateHasTabLocalRecovery(unconfirmed)).toBe(true);
    expect(jobCreateHasTabLocalRecovery(
      retryJobCreateUnchanged(unconfirmed)
    )).toBe(true);
    expect(jobCreateHasTabLocalRecovery(
      stopTrackingJobCreate(unconfirmed)
    )).toBe(true);
  });

  it("owns retry admission and blocker precedence", () => {
    const editing = createJobCreateWorkflow(DRAFT);
    const unconfirmed = stopWaitingForJobCreate(
      markJobCreateAwaitingConfirmation(beginJobCreateSigning(editing, ATTEMPT))
    );

    expect(jobCreateRetryDecision(editing, RETRY_CONTEXT)).toEqual({
      status: "unavailable"
    });
    expect(jobCreateRetryDecision(unconfirmed, RETRY_CONTEXT)).toEqual({
      status: "ready",
      workflow: unconfirmed
    });
    expect(jobCreateRetryDecision(unconfirmed, {
      ...RETRY_CONTEXT,
      apiOrigin: "https://next.example.test",
      actorRef: testPrincipalRef("principal:other"),
      credentialImportOpen: true
    })).toMatchObject({ status: "blocked", reason: "api-origin" });
    expect(jobCreateRetryDecision(unconfirmed, {
      ...RETRY_CONTEXT,
      actorRef: testPrincipalRef("principal:other"),
      credentialImportOpen: true
    })).toMatchObject({ status: "blocked", reason: "actor" });
    expect(jobCreateRetryDecision(unconfirmed, {
      ...RETRY_CONTEXT,
      credentialImportOpen: true
    })).toMatchObject({ status: "blocked", reason: "credential-import" });
  });

  it("admits exact observation only for the retained recovery attempt", () => {
    const editing = createJobCreateWorkflow(DRAFT);
    const unconfirmed = stopWaitingForJobCreate(
      markJobCreateAwaitingConfirmation(beginJobCreateSigning(editing, ATTEMPT))
    );
    const readyContext = {
      apiOrigin: RETRY_CONTEXT.apiOrigin,
      actorRef: RETRY_CONTEXT.actorRef,
      credentialImportOpen: false,
      credentialReady: true
    };

    expect(jobCreateObservationDecision(editing, readyContext)).toEqual({
      status: "unavailable"
    });
    expect(jobCreateObservationDecision(unconfirmed, readyContext)).toEqual({
      status: "ready",
      attempt: ATTEMPT
    });
    expect(jobCreateObservationDecision(
      stopTrackingJobCreate(unconfirmed),
      readyContext
    )).toEqual({ status: "ready", attempt: ATTEMPT });
    expect(jobCreateObservationDecision(unconfirmed, {
      ...readyContext,
      apiOrigin: "https://next.example.test",
      actorRef: testPrincipalRef("principal:other"),
      credentialImportOpen: true,
      credentialReady: false
    })).toMatchObject({ status: "blocked", reason: "api-origin" });
    expect(jobCreateObservationDecision(unconfirmed, {
      ...readyContext,
      actorRef: testPrincipalRef("principal:other"),
      credentialImportOpen: true,
      credentialReady: false
    })).toMatchObject({ status: "blocked", reason: "actor" });
    expect(jobCreateObservationDecision(unconfirmed, {
      ...readyContext,
      credentialImportOpen: true,
      credentialReady: false
    })).toMatchObject({ status: "blocked", reason: "credential-import" });
    expect(jobCreateObservationDecision(unconfirmed, {
      ...readyContext,
      credentialReady: false
    })).toMatchObject({ status: "blocked", reason: "credential" });

    expect(jobCreateOwnsRecoveryAttempt(unconfirmed, ATTEMPT)).toBe(true);
    expect(jobCreateOwnsRecoveryAttempt(unconfirmed, {
      ...ATTEMPT,
      body: `${ATTEMPT.body} `
    })).toBe(false);
    expect(jobCreateOwnsRecoveryAttempt(editing, ATTEMPT)).toBe(false);
    expect(admitJobCreateObservation(editing, {
      status: "running",
      attempt: ATTEMPT
    })).toEqual({ status: "idle" });
    expect(admitJobCreateObservation(unconfirmed, {
      status: "failure",
      attempt: ATTEMPT,
      message: "Still uncertain."
    })).toMatchObject({ status: "failure", attempt: ATTEMPT });
    expect(runningJobCreateObservation(ATTEMPT)).toEqual({
      status: "running",
      attempt: ATTEMPT
    });
    expect(jobCreateObservationFromFailure(ATTEMPT, {
      httpStatus: 404,
      message: "Untrusted server detail."
    })).toMatchObject({
      status: "not-visible",
      httpStatus: 404,
      attempt: ATTEMPT
    });
    expect(jobCreateObservationFromFailure(ATTEMPT, {
      message: "Safe failure."
    })).toMatchObject({
      status: "failure",
      message: "Safe failure.",
      attempt: ATTEMPT
    });
  });

  it("observes an uncertain create only when retained request and snapshot match", async () => {
    const unconfirmed = stopWaitingForJobCreate(markJobCreateAwaitingConfirmation(
      beginJobCreateSigning(createJobCreateWorkflow(DRAFT), ATTEMPT)
    ));
    const specificationFingerprint = await jobSpecificationFingerprint(
      parseJobCreateBody(ATTEMPT.body).specification
    );
    const snapshot = {
      submitterRef: testPrincipalRef("principal:one"),
      analysisKindRef: DRAFT.analysisKindRef,
      createdAt: "2026-07-15T00:00:00Z",
      jobRef: DRAFT.identity.jobRef,
      operationRef: DRAFT.identity.operationRef,
      projectRef: ATTEMPT.projectRef,
      requestFingerprint: testFingerprint(`sha256:${"a".repeat(64)}`),
      specificationFingerprint,
      description: DESCRIPTION,
      state: "submitted" as const
    };

    const observed = observeJobCreateFromRead(
      unconfirmed,
      jobRead(snapshot)
    );
    expect(observed).toMatchObject({ tag: "observed", attempt: ATTEMPT, snapshot });
    const collision = observeJobCreateFromRead(
      unconfirmed,
      jobRead({ ...snapshot, submitterRef: testPrincipalRef("principal:different") })
    );
    expect(collision).toMatchObject({ tag: "collision", attempt: ATTEMPT });
    expect(jobCreateHasTabLocalRecovery(collision)).toBe(false);
    expect(observeJobCreateFromRead(
      unconfirmed,
      jobRead({ ...snapshot, operationRef: testOperationRef("operation:different") })
    )).toMatchObject({ tag: "collision", attempt: ATTEMPT });
    expect(observeJobCreateFromRead(
      unconfirmed,
      jobRead({ ...snapshot, jobRef: testJobRef("job:different") })
    )).toMatchObject({ tag: "collision", attempt: ATTEMPT });
  });

  it("owns the active handoff and observation resolution atomically", async () => {
    const signing = beginJobCreateSigning(
      createJobCreateWorkflow(DRAFT),
      ATTEMPT
    );
    const awaiting = markJobCreateAwaitingConfirmation(signing);
    let runtime = recordJobCreateHandoff(
      startJobCreateSigningRuntime(
        createJobCreateWorkflow(DRAFT),
        signing
      ),
      signing,
      awaiting
    );

    const unconfirmed = stopWaitingForJobCreate(awaiting);
    runtime = stopWaitingForJobCreateRuntime(
      runtime,
      awaiting,
      unconfirmed
    );
    expect(runtime).toBe(unconfirmed);

    const specificationFingerprint = await jobSpecificationFingerprint(
      parseJobCreateBody(ATTEMPT.body).specification
    );
    const snapshot = {
      submitterRef: testPrincipalRef(ATTEMPT.actorRef),
      analysisKindRef: DRAFT.analysisKindRef,
      createdAt: "2026-07-15T00:00:00Z",
      jobRef: DRAFT.identity.jobRef,
      operationRef: DRAFT.identity.operationRef,
      projectRef: ATTEMPT.projectRef,
      requestFingerprint: testFingerprint(`sha256:${"a".repeat(64)}`),
      specificationFingerprint,
      description: DESCRIPTION,
      state: "submitted" as const
    };
    const observed = observeJobCreateFromRead(unconfirmed, jobRead(snapshot));
    runtime = reconcileJobCreateObservation(runtime, ATTEMPT, observed);

    expect(runtime).toMatchObject({ tag: "observed", snapshot });

    const reset = resetJobCreateRuntimeForContext(
      runtime,
      "credential-change",
      () => ({ jobRef: testJobRef("job:next"), operationRef: testOperationRef("operation:next") })
    );
    expect(reset.tag).toBe("editing");
  });

  it("retains an observed identity collision across an origin change", async () => {
    const signing = beginJobCreateSigning(
      createJobCreateWorkflow(DRAFT),
      ATTEMPT
    );
    const awaiting = markJobCreateAwaitingConfirmation(signing);
    const handedOff = recordJobCreateHandoff(
      startJobCreateSigningRuntime(
        createJobCreateWorkflow(DRAFT),
        signing
      ),
      signing,
      awaiting
    );
    const runtime = recordJobCreatePortFailureRuntime(
      handedOff,
      awaiting,
      recordJobCreatePortFailure(awaiting, "The response was lost.")
    );
    const unconfirmed = runtime;
    expect(unconfirmed.tag).toBe("unconfirmed");
    if (unconfirmed.tag !== "unconfirmed") return;
    const specificationFingerprint = await jobSpecificationFingerprint(
      parseJobCreateBody(ATTEMPT.body).specification
    );
    const collision = observeJobCreateFromRead(unconfirmed, jobRead({
      submitterRef: testPrincipalRef(ATTEMPT.actorRef),
      analysisKindRef: DRAFT.analysisKindRef,
      createdAt: "2026-07-15T00:00:00Z",
      jobRef: DRAFT.identity.jobRef,
      operationRef: testOperationRef("operation:different"),
      projectRef: ATTEMPT.projectRef,
      requestFingerprint: testFingerprint(`sha256:${"a".repeat(64)}`),
      specificationFingerprint,
      description: DESCRIPTION,
      state: "submitted" as const
    }));

    const reconciled = reconcileJobCreateObservation(
      runtime,
      ATTEMPT,
      collision
    );
    expect(reconciled.tag).toBe("collision");

    const reset = resetJobCreateRuntimeForContext(
      reconciled,
      "origin-change",
      () => ({ jobRef: testJobRef("job:unused"), operationRef: testOperationRef("operation:unused") })
    );
    expect(reset).toBe(reconciled);
  });

  it("admits only the exact retry handoff and current settlement", () => {
    const signing = beginJobCreateSigning(
      createJobCreateWorkflow(DRAFT),
      ATTEMPT
    );
    const awaiting = markJobCreateAwaitingConfirmation(signing);
    let runtime = recordJobCreateHandoff(
      startJobCreateSigningRuntime(
        createJobCreateWorkflow(DRAFT),
        signing
      ),
      signing,
      awaiting
    );
    runtime = recordJobCreatePortFailureRuntime(
      runtime,
      awaiting,
      recordJobCreatePortFailure(awaiting, "The first response was lost.")
    );
    expect(runtime.tag).toBe("unconfirmed");
    if (runtime.tag !== "unconfirmed") return;

    const retrySigning = retryJobCreateUnchanged(runtime);
    runtime = startJobCreateSigningRuntime(runtime, retrySigning);
    const failedBeforeHandoff = endJobCreateBeforeHandoff(
      runtime,
      retrySigning,
      recordJobCreatePreHandoffFailure(
        retrySigning,
        "Retry could not be signed."
      )
    );
    expect(failedBeforeHandoff).toMatchObject({
      tag: "unconfirmed",
      attempt: ATTEMPT,
      retryIssue: "Retry could not be signed."
    });
    const retryAwaiting = markJobCreateAwaitingConfirmation(retrySigning);
    expect(recordJobCreateHandoff(
      runtime,
      retrySigning,
      {
        ...retryAwaiting,
        attempt: { ...ATTEMPT, body: `${ATTEMPT.body} ` }
      }
    )).toBe(runtime);
    runtime = recordJobCreateHandoff(
      runtime,
      retrySigning,
      retryAwaiting
    );
    expect(runtime).toBe(retryAwaiting);
    expect(recordJobCreatePortFailureRuntime(
      runtime,
      awaiting,
      recordJobCreatePortFailure(awaiting, "A stale request failed.")
    )).toBe(runtime);

    const impossibleRejectedRetry = recordJobCreateSettled(
      runtime,
      retryAwaiting,
      {
        tag: "rejected",
        attempt: ATTEMPT,
        rejection: { httpStatus: 403, title: "Authorization denied" }
      }
    );
    expect(impossibleRejectedRetry).toBe(runtime);

    const rejected = recordJobCreateResult(
      retryAwaiting,
      {
        status: "rejected",
        httpStatus: 403,
        problem: { status: 403, title: "Authorization denied" },
        problemSource: "problem-json"
      }
    );
    expect(rejected).toMatchObject({
      tag: "unconfirmed",
      attempt: ATTEMPT,
      retryIssue: "The retry was not accepted (403): Authorization denied"
    });
    if (rejected.tag !== "unconfirmed") return;

    expect(recordJobCreateSettled(
      runtime,
      awaiting,
      rejected
    )).toBe(runtime);

    runtime = recordJobCreateSettled(
      runtime,
      retryAwaiting,
      rejected
    );

    expect(runtime).toBe(rejected);
  });

  it("rejects a signing workflow prepared for another editable draft", () => {
    const runtime = createJobCreateWorkflow(DRAFT);
    const otherDraft = {
      ...DRAFT,
      identity: { ...DRAFT.identity, jobRef: testJobRef("job:other") }
    };
    const otherSigning = beginJobCreateSigning(
      createJobCreateWorkflow(otherDraft),
      {
        ...ATTEMPT,
        draft: {
          ...otherDraft,
          specification: ATTEMPT.draft.specification
        }
      }
    );

    expect(startJobCreateSigningRuntime(runtime, otherSigning)).toBe(runtime);
  });

  it("keeps the draft identity when preparation fails before handoff", () => {
    const signing = beginJobCreateSigning(
      createJobCreateWorkflow(DRAFT),
      ATTEMPT
    );

    const editing = recordJobCreatePreHandoffFailure(
      signing,
      "Submission could not be signed."
    );

    expect(editing).toMatchObject({ tag: "editing", draft: DRAFT });
    expect(jobCreateDraft(editing)).toStrictEqual(DRAFT);
    expect(jobCreateLocksCredential(editing)).toBe(false);
  });

  it("keeps an unconfirmed attempt frozen through retry preparation failure", () => {
    const awaiting = markJobCreateAwaitingConfirmation(
      beginJobCreateSigning(createJobCreateWorkflow(DRAFT), ATTEMPT)
    );
    const unconfirmed = stopWaitingForJobCreate(awaiting);
    const retry = retryJobCreateUnchanged(unconfirmed);

    expect(retry.attempt).toBe(ATTEMPT);
    const restored = recordJobCreatePreHandoffFailure(
      retry,
      "The safe retry could not be prepared."
    );
    expect(restored).toMatchObject({
      tag: "unconfirmed",
      attempt: ATTEMPT,
      retryIssue: "The safe retry could not be prepared."
    });
    expect(jobCreateLocksCredential(restored)).toBe(false);
    expect(jobCreateCanChangeScope(restored)).toBe(false);
  });

  it("does not let a rejected retry erase an earlier unconfirmed submission", () => {
    const firstAttempt = markJobCreateAwaitingConfirmation(
      beginJobCreateSigning(createJobCreateWorkflow(DRAFT), ATTEMPT)
    );
    const unconfirmed = stopWaitingForJobCreate(firstAttempt);
    const retry = markJobCreateAwaitingConfirmation(
      retryJobCreateUnchanged(unconfirmed)
    );

    const preserved = recordJobCreateResult(
      retry,
      {
        status: "rejected",
        httpStatus: 403,
        problem: { status: 403, title: "Authorization denied" },
        problemSource: "problem-json"
      }
    );

    expect(preserved).toMatchObject({
      tag: "unconfirmed",
      attempt: ATTEMPT,
      uncertainty: { cause: "stopped-waiting" },
      retryIssue: "The retry was not accepted (403): Authorization denied"
    });
    expect(jobCreateLocksCredential(preserved)).toBe(false);
    expect(jobCreateCanChangeScope(preserved)).toBe(false);
  });

  it("keeps non-definitive Problem feedback without erasing earlier uncertainty", () => {
    const result = {
      status: "unconfirmed",
      cause: "unconfirmed-response",
      httpStatus: 503,
      message: "Acceptance is unconfirmed. Retry the same submission.",
      problem: {
        status: 503,
        title: "Provider unavailable",
        detail: "Model service is restarting"
      },
      problemSource: "informative-problem-json"
    } as const;
    const firstAwaiting = markJobCreateAwaitingConfirmation(
      beginJobCreateSigning(createJobCreateWorkflow(DRAFT), ATTEMPT)
    );
    expect(recordJobCreateResult(firstAwaiting, result)).toMatchObject({
      tag: "unconfirmed",
      uncertainty: {
        cause: "unconfirmed-response",
        message:
          "Provider unavailable: Model service is restarting — Acceptance is unconfirmed. Retry the same submission."
      }
    });

    const earlier = stopWaitingForJobCreate(firstAwaiting);
    const retry = markJobCreateAwaitingConfirmation(
      retryJobCreateUnchanged(earlier)
    );
    expect(recordJobCreateResult(retry, result)).toMatchObject({
      tag: "unconfirmed",
      uncertainty: { cause: "stopped-waiting" },
      retryIssue:
        "Provider unavailable: Model service is restarting — Acceptance is unconfirmed. Retry the same submission."
    });
  });

  it("preserves an unconfirmed attempt across credential replacement", () => {
    const unconfirmed = stopWaitingForJobCreate(
      markJobCreateAwaitingConfirmation(
        beginJobCreateSigning(createJobCreateWorkflow(DRAFT), ATTEMPT)
      )
    );

    const preserved = resetJobCreateForCredentialChange(
      unconfirmed,
      () => ({ jobRef: testJobRef("job:unused"), operationRef: testOperationRef("operation:unused") })
    );

    expect(preserved).toBe(unconfirmed);
    expect(jobCreateDraft(preserved)).toStrictEqual(DRAFT);
    expect(jobCreateLocksCredential(preserved)).toBe(false);
  });

  it("records only semantic committed and rejected outcomes", () => {
    const awaiting = markJobCreateAwaitingConfirmation(
      beginJobCreateSigning(createJobCreateWorkflow(DRAFT), ATTEMPT)
    );
    const response = {
      schemaId: JOB_CREATE_RESPONSE_SCHEMA_ID,
      submitterRef: testPrincipalRef("principal:one"),
      analysisKindRef: DRAFT.analysisKindRef,
      createdAt: "2026-07-13T09:00:00Z",
      jobRef: DRAFT.identity.jobRef,
      operationRef: DRAFT.identity.operationRef,
      projectRef: ATTEMPT.projectRef,
      replayed: false,
      requestFingerprint: testFingerprint(`sha256:${"a".repeat(64)}`),
      specificationFingerprint: testFingerprint(`sha256:${"b".repeat(64)}`)
    };

    expect(
      recordJobCreateResult(
        awaiting,
        { status: "committed", httpStatus: 201, response }
      )
    ).toMatchObject({ tag: "committed", attempt: ATTEMPT, response });
    expect(
      recordJobCreateResult(
        awaiting,
        {
          status: "rejected",
          httpStatus: 409,
          problem: { status: 409, title: "Operation conflict" },
          problemSource: "problem-json"
        }
      )
    ).toMatchObject({
      tag: "rejected",
      attempt: ATTEMPT,
      rejection: { httpStatus: 409, title: "Operation conflict" }
    });
  });

  it("binds committed receipts only to matching current Job reads", () => {
    const awaiting = markJobCreateAwaitingConfirmation(
      beginJobCreateSigning(createJobCreateWorkflow(DRAFT), ATTEMPT)
    );
    const result = recordJobCreateResult(awaiting, {
      status: "committed",
      httpStatus: 201,
      response: {
        schemaId: JOB_CREATE_RESPONSE_SCHEMA_ID,
        submitterRef: ATTEMPT.actorRef,
        analysisKindRef: DRAFT.analysisKindRef,
        createdAt: "2026-07-13T09:00:00Z",
        jobRef: DRAFT.identity.jobRef,
        operationRef: DRAFT.identity.operationRef,
        projectRef: ATTEMPT.projectRef,
        replayed: false,
        requestFingerprint: testFingerprint(`sha256:${"a".repeat(64)}`),
        specificationFingerprint: testFingerprint(`sha256:${"b".repeat(64)}`)
      }
    });
    if (result.tag !== "committed") {
      throw new Error("Expected committed Job-create workflow.");
    }
    const receipt = result.response;
    const current = {
      submitterRef: receipt.submitterRef,
      analysisKindRef: receipt.analysisKindRef,
      createdAt: receipt.createdAt,
      description: requireJobDescription("changed description", "Changed later"),
      jobRef: receipt.jobRef,
      operationRef: receipt.operationRef,
      projectRef: receipt.projectRef,
      requestFingerprint: receipt.requestFingerprint,
      specificationFingerprint: receipt.specificationFingerprint,
      state: "cancelled" as const
    };

    expect(committedJobCreateMatchesRead(
      result,
      jobRead(current)
    )).toBe(true);
    expect(committedJobCreateMatchesRead(
      result,
      jobRead({
        ...current,
        submitterRef: testPrincipalRef("principal:other")
      })
    )).toBe(false);
    expect(committedJobCreateMatchesRead(
      result,
      jobRead(current, "different specification")
    )).toBe(false);
  });

  it("rotates identity exactly once on the first edit after rejection", () => {
    const awaiting = markJobCreateAwaitingConfirmation(
      beginJobCreateSigning(createJobCreateWorkflow(DRAFT), ATTEMPT)
    );
    const rejected = recordJobCreateResult(
      awaiting,
      {
        status: "rejected",
        httpStatus: 409,
        problem: { status: 409, title: "Operation conflict" },
        problemSource: "problem-json"
      }
    );
    let identityCalls = 0;
    const edited = editJobCreateDraft(
      rejected,
      { specification: "{\"charge\":1}" },
      () => {
        identityCalls += 1;
        return { jobRef: testJobRef("job:two"), operationRef: testOperationRef("operation:two") };
      }
    );
    const editedAgain = editJobCreateDraft(
      edited,
      { specification: "{\"charge\":2}" },
      () => {
        identityCalls += 1;
        return { jobRef: testJobRef("job:three"), operationRef: testOperationRef("operation:three") };
      }
    );

    expect(jobCreateDraft(editedAgain)).toMatchObject({
      identity: {
        jobRef: testJobRef("job:two"),
        operationRef: testOperationRef("operation:two")
      },
      specification: "{\"charge\":2}"
    });
    expect(identityCalls).toBe(1);
  });

  it("does not abandon an unconfirmed identity", () => {
    const unconfirmed = stopWaitingForJobCreate(
      markJobCreateAwaitingConfirmation(
        beginJobCreateSigning(createJobCreateWorkflow(DRAFT), ATTEMPT)
      )
    );

    expect(() =>
      editJobCreateDraft(unconfirmed, { specification: "{}" }, () => ({
        jobRef: testJobRef("job:two"),
        operationRef: testOperationRef("operation:two")
      }))
    ).toThrow("Cannot edit Job-create while unconfirmed.");
    expect(() =>
      startNewJobCreate(unconfirmed, {
        jobRef: testJobRef("job:two"),
        operationRef: testOperationRef("operation:two")
      })
    ).toThrow("Cannot start a new Job-create while unconfirmed.");
  });

  it("requires an explicit stop before rotating an unconfirmed identity", () => {
    const unconfirmed = stopWaitingForJobCreate(
      markJobCreateAwaitingConfirmation(
        beginJobCreateSigning(createJobCreateWorkflow(DRAFT), ATTEMPT)
      )
    );
    if (unconfirmed.tag !== "unconfirmed") {
      throw new Error("Expected an unconfirmed fixture.");
    }
    const notTracked = stopTrackingJobCreate(unconfirmed);

    expect(notTracked).toMatchObject({
      tag: "not-tracked",
      attempt: ATTEMPT,
      uncertainty: unconfirmed.uncertainty
    });
    expect(resumeTrackingJobCreate(notTracked)).toEqual(unconfirmed);
    expect(
      startDifferentJobCreate(notTracked, {
        jobRef: testJobRef("job:two"),
        operationRef: testOperationRef("operation:two")
      })
    ).toEqual({
      tag: "editing",
      draft: {
        ...DRAFT,
        identity: {
          jobRef: testJobRef("job:two"),
          operationRef: testOperationRef("operation:two")
        }
      }
    });
  });

  it("rotates a rejected identity when the credential authority changes", () => {
    const rejected = recordJobCreateResult(
      markJobCreateAwaitingConfirmation(
        beginJobCreateSigning(createJobCreateWorkflow(DRAFT), ATTEMPT)
      ),
      {
        status: "rejected",
        httpStatus: 409,
        problem: { status: 409, title: "Operation conflict" },
        problemSource: "problem-json"
      }
    );

    expect(
      resetJobCreateForCredentialChange(rejected, () => ({
        jobRef: testJobRef("job:two"),
        operationRef: testOperationRef("operation:two")
      }))
    ).toMatchObject({
      tag: "editing",
      draft: {
        identity: {
          jobRef: testJobRef("job:two"),
          operationRef: testOperationRef("operation:two")
        },
        analysisKindRef: null
      }
    });
  });

  it("preserves an unconfirmed attempt but blocks retry at another origin", () => {
    const unconfirmed = stopWaitingForJobCreate(
      markJobCreateAwaitingConfirmation(
        beginJobCreateSigning(createJobCreateWorkflow(DRAFT), ATTEMPT)
      )
    );
    const changed = resetJobCreateForOriginChange(unconfirmed, () => ({
      jobRef: testJobRef("job:unused"),
      operationRef: testOperationRef("operation:unused")
    }));

    expect(changed).toMatchObject({
      tag: "unconfirmed",
      attempt: ATTEMPT,
      uncertainty: { cause: "stopped-waiting" }
    });
    expect(jobCreateRetryDecision(changed, {
      ...RETRY_CONTEXT,
      apiOrigin: "https://next.example.test"
    })).toMatchObject({ status: "blocked", reason: "api-origin" });
    expect(jobCreateRetryDecision(changed, RETRY_CONTEXT)).toMatchObject({
      status: "ready",
      workflow: changed
    });
  });

  it("rotates a rejected retry identity if the origin changes during signing", () => {
    const rejected = recordJobCreateResult(
      markJobCreateAwaitingConfirmation(
        beginJobCreateSigning(createJobCreateWorkflow(DRAFT), ATTEMPT)
      ),
      {
        status: "rejected",
        httpStatus: 409,
        problem: { status: 409, title: "Operation conflict" },
        problemSource: "problem-json"
      }
    );

    expect(
      resetJobCreateForOriginChange(
        retryJobCreateUnchanged(rejected),
        () => ({ jobRef: testJobRef("job:two"), operationRef: testOperationRef("operation:two") })
      )
    ).toMatchObject({
      tag: "editing",
      draft: {
        identity: {
          jobRef: testJobRef("job:two"),
          operationRef: testOperationRef("operation:two")
        },
        analysisKindRef: null
      }
    });
  });
});
