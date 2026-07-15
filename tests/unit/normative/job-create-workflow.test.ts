import { describe, expect, it } from "vitest";
import { parseJobCreateBody } from "../../../src/api/contract";
import { jobCreateFingerprints } from "../../../src/api/job-create-identity";

import {
  beginJobCreateSigning,
  createJobCreateWorkflow,
  editJobCreateDraft,
  jobCreateCanChangeScope,
  jobCreateDraft,
  jobCreateHasTabLocalRecovery,
  jobCreateLocksCredential,
  jobCreateRetryDecision,
  markJobCreateAwaitingConfirmation,
  observeJobCreateFromSnapshot,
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
  jobCreateObservationDecision,
  jobCreateOwnsRecoveryAttempt
} from "../../../src/features/workspace/job-create-observation";

const DRAFT: JobCreateDraft = {
  jobRef: "job:one",
  operationRef: "operation:one",
  analysisKindRef: "analysis:nmr",
  specificationJson: "{}"
};

const ATTEMPT: PreparedJobCreateAttempt = {
  actorRef: "actor:one",
  draft: DRAFT,
  projectRef: "project:alpha",
  body: JSON.stringify({
    job_ref: DRAFT.jobRef,
    operation_ref: DRAFT.operationRef,
    project_ref: "project:alpha",
    analysis_kind_ref: DRAFT.analysisKindRef,
    specification: {}
  }),
  specification: {},
  url: "https://api.example.test/v1/jobs"
};

const RETRY_CONTEXT = {
  apiOrigin: "https://api.example.test",
  actorRef: "actor:one",
  credentialImportOpen: false,
  scopeRefreshRunning: false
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
      actorRef: "actor:other",
      credentialImportOpen: true,
      scopeRefreshRunning: true
    })).toMatchObject({ status: "blocked", reason: "api-origin" });
    expect(jobCreateRetryDecision(unconfirmed, {
      ...RETRY_CONTEXT,
      actorRef: "actor:other",
      credentialImportOpen: true,
      scopeRefreshRunning: true
    })).toMatchObject({ status: "blocked", reason: "actor" });
    expect(jobCreateRetryDecision(unconfirmed, {
      ...RETRY_CONTEXT,
      credentialImportOpen: true,
      scopeRefreshRunning: true
    })).toMatchObject({ status: "blocked", reason: "credential-import" });
    expect(jobCreateRetryDecision(unconfirmed, {
      ...RETRY_CONTEXT,
      scopeRefreshRunning: true
    })).toMatchObject({ status: "blocked", reason: "scope-refresh" });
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
      actorRef: "actor:other",
      credentialImportOpen: true,
      credentialReady: false
    })).toMatchObject({ status: "blocked", reason: "api-origin" });
    expect(jobCreateObservationDecision(unconfirmed, {
      ...readyContext,
      actorRef: "actor:other",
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
  });

  it("observes an uncertain create only when retained request and snapshot match", async () => {
    const unconfirmed = stopWaitingForJobCreate(markJobCreateAwaitingConfirmation(
      beginJobCreateSigning(createJobCreateWorkflow(DRAFT), ATTEMPT)
    ));
    const fingerprints = await jobCreateFingerprints(
      parseJobCreateBody(ATTEMPT.body)
    );
    const snapshot = {
      actorRef: "actor:one",
      analysisKindRef: DRAFT.analysisKindRef,
      createdAt: "2026-07-15T00:00:00Z",
      jobRef: DRAFT.jobRef,
      operationRef: DRAFT.operationRef,
      projectRef: ATTEMPT.projectRef,
      ...fingerprints,
      state: "submitted" as const
    };

    const observed = await observeJobCreateFromSnapshot(
      unconfirmed,
      snapshot
    );
    expect(observed).toMatchObject({ tag: "observed", attempt: ATTEMPT, snapshot });
    expect(await observeJobCreateFromSnapshot(
      unconfirmed,
      { ...snapshot, actorRef: "actor:different" }
    )).toMatchObject({ tag: "collision", attempt: ATTEMPT });
    expect(await observeJobCreateFromSnapshot(
      unconfirmed,
      { ...snapshot, operationRef: "operation:different" }
    )).toMatchObject({ tag: "collision", attempt: ATTEMPT });
    expect(await observeJobCreateFromSnapshot(
      unconfirmed,
      { ...snapshot, jobRef: "job:different" }
    )).toMatchObject({ tag: "collision", attempt: ATTEMPT });
    expect(await observeJobCreateFromSnapshot(
      unconfirmed,
      { ...snapshot, requestFingerprint: `sha256:${"c".repeat(64)}` }
    )).toMatchObject({ tag: "collision", attempt: ATTEMPT });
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
    expect(jobCreateDraft(editing)).toBe(DRAFT);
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
        problem: { status: 403, title: "Different principal" }
      },
      String
    );

    expect(preserved).toMatchObject({
      tag: "unconfirmed",
      attempt: ATTEMPT,
      uncertainty: { cause: "stopped-waiting" },
      retryIssue: "The retry was not accepted (403): Different principal"
    });
    expect(jobCreateLocksCredential(preserved)).toBe(false);
    expect(jobCreateCanChangeScope(preserved)).toBe(false);
  });

  it("preserves an unconfirmed attempt across credential replacement", () => {
    const unconfirmed = stopWaitingForJobCreate(
      markJobCreateAwaitingConfirmation(
        beginJobCreateSigning(createJobCreateWorkflow(DRAFT), ATTEMPT)
      )
    );

    const preserved = resetJobCreateForCredentialChange(
      unconfirmed,
      () => ({ jobRef: "job:unused", operationRef: "operation:unused" })
    );

    expect(preserved).toBe(unconfirmed);
    expect(jobCreateDraft(preserved)).toBe(DRAFT);
    expect(jobCreateLocksCredential(preserved)).toBe(false);
  });

  it("records only semantic committed and rejected outcomes", () => {
    const awaiting = markJobCreateAwaitingConfirmation(
      beginJobCreateSigning(createJobCreateWorkflow(DRAFT), ATTEMPT)
    );
    const response = {
      schemaId: "nmr.job.create.response.v1" as const,
      actorRef: "actor:one",
      analysisKindRef: DRAFT.analysisKindRef,
      createdAt: "2026-07-13T09:00:00Z",
      jobRef: DRAFT.jobRef,
      operationRef: DRAFT.operationRef,
      projectRef: ATTEMPT.projectRef,
      replayed: false,
      requestFingerprint: `sha256:${"a".repeat(64)}`,
      specificationFingerprint: `sha256:${"b".repeat(64)}`
    };

    expect(
      recordJobCreateResult(
        awaiting,
        { status: "committed", httpStatus: 201, response },
        String
      )
    ).toMatchObject({ tag: "committed", attempt: ATTEMPT, response });
    expect(
      recordJobCreateResult(
        awaiting,
        {
          status: "rejected",
          httpStatus: 409,
          problem: { status: 409, title: "Operation conflict" }
        },
        String
      )
    ).toMatchObject({
      tag: "rejected",
      attempt: ATTEMPT,
      rejection: { httpStatus: 409, title: "Operation conflict" }
    });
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
        problem: { status: 409, title: "Operation conflict" }
      },
      String
    );
    let identityCalls = 0;
    const edited = editJobCreateDraft(
      rejected,
      { specificationJson: "{\"charge\":1}" },
      () => {
        identityCalls += 1;
        return { jobRef: "job:two", operationRef: "operation:two" };
      }
    );
    const editedAgain = editJobCreateDraft(
      edited,
      { specificationJson: "{\"charge\":2}" },
      () => {
        identityCalls += 1;
        return { jobRef: "job:three", operationRef: "operation:three" };
      }
    );

    expect(jobCreateDraft(editedAgain)).toMatchObject({
      jobRef: "job:two",
      operationRef: "operation:two",
      specificationJson: "{\"charge\":2}"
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
      editJobCreateDraft(unconfirmed, { specificationJson: "{}" }, () => ({
        jobRef: "job:two",
        operationRef: "operation:two"
      }))
    ).toThrow("Cannot edit Job-create while unconfirmed.");
    expect(() =>
      startNewJobCreate(unconfirmed, {
        jobRef: "job:two",
        operationRef: "operation:two"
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
        jobRef: "job:two",
        operationRef: "operation:two"
      })
    ).toEqual({
      tag: "editing",
      draft: {
        ...DRAFT,
        jobRef: "job:two",
        operationRef: "operation:two"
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
        problem: { status: 409, title: "Operation conflict" }
      },
      String
    );

    expect(
      resetJobCreateForCredentialChange(rejected, () => ({
        jobRef: "job:two",
        operationRef: "operation:two"
      }))
    ).toMatchObject({
      tag: "editing",
      draft: {
        jobRef: "job:two",
        operationRef: "operation:two",
        analysisKindRef: ""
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
      jobRef: "job:unused",
      operationRef: "operation:unused"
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
        problem: { status: 409, title: "Operation conflict" }
      },
      String
    );

    expect(
      resetJobCreateForOriginChange(
        retryJobCreateUnchanged(rejected),
        () => ({ jobRef: "job:two", operationRef: "operation:two" })
      )
    ).toMatchObject({
      tag: "editing",
      draft: {
        jobRef: "job:two",
        operationRef: "operation:two",
        analysisKindRef: ""
      }
    });
  });
});
