import { describe, expect, it } from "vitest";

import {
  JOB_CREATE_RESPONSE_SCHEMA_ID
} from "../../../src/api/job-create";
import {
  JOB_READ_RESPONSE_SCHEMA_ID
} from "../../../src/api/job-read";
import { requireJobDescription } from "../../../src/api/job-description";
import { requireJobRef } from "../../../src/api/job-ref";
import { requireOperationRef } from "../../../src/api/operation-ref";
import { requireSha256Fingerprint } from "../../../src/api/sha256-fingerprint";
import {
  beginJobCreateSigning,
  committedJobCreateMatchesRead,
  createJobCreateWorkflow,
  editJobCreateDraft,
  ensureJobCreateIdentity,
  jobCreateCanChangeScope,
  jobCreateCanEdit,
  jobCreateHasTabLocalRecovery,
  jobCreateLocksCredential,
  jobCreateMessage,
  jobCreateRetryDecision,
  markJobCreateAwaitingConfirmation,
  recordJobCreateResult,
  retryJobCreateUnchanged,
  sameJobCreateDraft,
  startNewJobCreate,
  stopWaitingForJobCreate,
  type JobCreateDraft,
  type JobCreateIdentity,
  type JobCreateWorkflow,
  type PreparedJobCreateAttempt
} from "../../../src/features/workspace/job-create-workflow";
import { analysisKindRef, principalRef, projectRef } from "../helpers/public-api-refs";
import { testJobSpecification } from "../helpers/job-specification";
import { jobSnapshot } from "../helpers/job-snapshot";

const ACTOR = principalRef("principal:one");
const PROJECT = projectRef("project:alpha");
const ANALYSIS_KIND = analysisKindRef("nmr");
const OPERATION = requireOperationRef("test operation", "operation:one");
const NEXT_OPERATION = requireOperationRef("test operation", "operation:two");
const JOB = requireJobRef("test Job", "job:server-assigned");
const REQUEST_FINGERPRINT = requireSha256Fingerprint(
  "test request fingerprint",
  `sha256:${"a".repeat(64)}`
);
const SPECIFICATION_FINGERPRINT = requireSha256Fingerprint(
  "test specification fingerprint",
  `sha256:${"b".repeat(64)}`
);
const DESCRIPTION = requireJobDescription("test description", "Proton calculation");
const SPECIFICATION = testJobSpecification("1H NMR");

const IDENTITY: JobCreateIdentity = Object.freeze({ operationRef: OPERATION });
const DRAFT: JobCreateDraft = Object.freeze({
  identity: IDENTITY,
  analysisKindSelection: { ref: ANALYSIS_KIND },
  description: DESCRIPTION,
  specification: SPECIFICATION
});
const ATTEMPT: PreparedJobCreateAttempt = Object.freeze({
  actorRef: ACTOR,
  analysisKindSelection: DRAFT.analysisKindSelection,
  draft: Object.freeze({
    identity: IDENTITY,
    analysisKindRef: ANALYSIS_KIND,
    description: DESCRIPTION,
    specification: SPECIFICATION
  }),
  projectRef: PROJECT,
  body: JSON.stringify({ operation_ref: OPERATION }),
  url: "https://api.example.test/v1/jobs"
});

function committed(replayed = false): Extract<JobCreateWorkflow, { tag: "committed" }> {
  return {
    tag: "committed",
    jobRead: { status: "pending" },
    attempt: ATTEMPT,
    httpStatus: replayed ? 200 : 201,
    response: {
      schemaId: JOB_CREATE_RESPONSE_SCHEMA_ID,
      submitterRef: ACTOR,
      analysisKindRef: ANALYSIS_KIND,
      createdAt: "2026-08-02T00:00:00Z",
      jobRef: JOB,
      operationRef: OPERATION,
      projectRef: PROJECT,
      replayed,
      requestFingerprint: REQUEST_FINGERPRINT,
      specificationFingerprint: SPECIFICATION_FINGERPRINT
    }
  };
}

function unconfirmed(): Extract<JobCreateWorkflow, { tag: "unconfirmed" }> {
  return {
    tag: "unconfirmed",
    attempt: ATTEMPT,
    uncertainty: {
      cause: "network-error",
      message: "The outcome is unknown."
    }
  };
}

describe("Job-create workflow", () => {
  it("uses operation_ref as the complete client-owned submission identity", () => {
    const workflow = createJobCreateWorkflow({ ...DRAFT, identity: null });
    const next = ensureJobCreateIdentity(workflow, () => IDENTITY);

    expect(next).toEqual({ tag: "editing", draft: { ...DRAFT, identity: IDENTITY } });
    if (next.tag !== "editing" || next.draft.identity === null) throw new Error("Expected identity.");
    expect(Object.keys(next.draft.identity)).toEqual(["operationRef"]);
  });

  it("prepares one exact attempt and preserves it across uncertain retry", () => {
    const signing = beginJobCreateSigning(createJobCreateWorkflow(DRAFT), ATTEMPT);
    const awaiting = markJobCreateAwaitingConfirmation(signing);
    const uncertain = stopWaitingForJobCreate(awaiting);
    const retry = retryJobCreateUnchanged(uncertain);

    expect(retry.attempt).toBe(ATTEMPT);
    expect(retry.resume).toEqual({
      tag: "unconfirmed",
      uncertainty: uncertain.uncertainty
    });
    expect(jobCreateHasTabLocalRecovery(uncertain)).toBe(true);
  });

  it("records a server-assigned Job receipt without manufacturing current Job state", () => {
    const awaiting = markJobCreateAwaitingConfirmation(
      beginJobCreateSigning(createJobCreateWorkflow(DRAFT), ATTEMPT)
    );
    const result = recordJobCreateResult(awaiting, {
      status: "committed",
      httpStatus: 201,
      response: committed().response
    });

    expect(result).toEqual(committed());
    expect(jobCreateMessage(result)).toBe("Submitted (201): job:server-assigned");
  });

  it("starts a distinct submission only by minting a new operation identity", () => {
    const nextIdentity = Object.freeze({ operationRef: NEXT_OPERATION });
    const next = startNewJobCreate(committed(), nextIdentity);

    expect(next.tag).toBe("editing");
    expect(next.draft.identity).toBe(nextIdentity);
    expect(next.draft.description).toBe(DESCRIPTION);
    expect(next.draft.specification).toBe(SPECIFICATION);
  });

  it("edits a settled draft with a fresh operation identity", () => {
    const nextIdentity = Object.freeze({ operationRef: NEXT_OPERATION });
    const edited = editJobCreateDraft(
      committed(),
      { description: "Revised" },
      () => nextIdentity
    );
    expect(edited.draft.identity).toBe(nextIdentity);
    expect(edited.draft.description).toBe("Revised");
  });

  it("binds exact retry to API origin, signer, and closed credential import", () => {
    const workflow = unconfirmed();
    expect(jobCreateRetryDecision(workflow, {
      apiOrigin: "https://api.example.test",
      actorRef: ACTOR,
      credentialImportRunning: false
    })).toEqual({ status: "ready", workflow });
    expect(jobCreateRetryDecision(workflow, {
      apiOrigin: "https://other.example.test",
      actorRef: ACTOR,
      credentialImportRunning: false
    })).toMatchObject({ status: "blocked", reason: "api-origin" });
    const invalidOriginWorkflow = {
      ...workflow,
      attempt: { ...workflow.attempt, url: "not-a-url" }
    };
    expect(jobCreateRetryDecision(invalidOriginWorkflow, {
      apiOrigin: "https://api.example.test",
      actorRef: ACTOR,
      credentialImportRunning: false
    })).toMatchObject({ status: "blocked", reason: "invalid-api-origin" });
    expect(jobCreateRetryDecision(workflow, {
      apiOrigin: "https://api.example.test",
      actorRef: principalRef("principal:two"),
      credentialImportRunning: false
    })).toMatchObject({ status: "blocked", reason: "actor" });
    expect(jobCreateRetryDecision(workflow, {
      apiOrigin: "https://api.example.test",
      actorRef: ACTOR,
      credentialImportRunning: true
    })).toMatchObject({ status: "blocked", reason: "credential-import" });
  });

  it("admits an authoritative current read by immutable creation identity", () => {
    const workflow = committed();
    const response = {
      schemaId: JOB_READ_RESPONSE_SCHEMA_ID,
      job: jobSnapshot({
        submitterRef: ACTOR,
        analysisKindRef: ANALYSIS_KIND,
        createdAt: workflow.response.createdAt,
        description: requireJobDescription("current description", "Changed later"),
        jobRef: JOB,
        operationRef: OPERATION,
        projectRef: PROJECT,
        requestFingerprint: REQUEST_FINGERPRINT,
        specificationFingerprint: SPECIFICATION_FINGERPRINT,
        state: "closed"
      }),
      specification: SPECIFICATION
    } as const;

    expect(committedJobCreateMatchesRead(workflow, response)).toBe(true);
    expect(committedJobCreateMatchesRead(workflow, {
      ...response,
      job: jobSnapshot({ ...response.job, operationRef: NEXT_OPERATION })
    })).toBe(false);
    expect(committedJobCreateMatchesRead(workflow, {
      ...response,
      specification: testJobSpecification("different input")
    })).toBe(false);
  });

  it("keeps editing and scope/credential locks aligned with the compact state machine", () => {
    const editing = createJobCreateWorkflow(DRAFT);
    const signing = beginJobCreateSigning(editing, ATTEMPT);
    const awaiting = markJobCreateAwaitingConfirmation(signing);
    const uncertain = stopWaitingForJobCreate(awaiting);

    expect(jobCreateCanEdit(editing)).toBe(true);
    expect(jobCreateCanEdit(uncertain)).toBe(false);
    expect(jobCreateCanChangeScope(committed())).toBe(true);
    expect(jobCreateCanChangeScope(uncertain)).toBe(false);
    expect(jobCreateLocksCredential(signing)).toBe(true);
    expect(jobCreateLocksCredential(awaiting)).toBe(true);
    expect(jobCreateLocksCredential(uncertain)).toBe(false);
  });

  it("compares drafts by operation identity and authored values only", () => {
    expect(sameJobCreateDraft(DRAFT, { ...DRAFT })).toBe(true);
    expect(sameJobCreateDraft(DRAFT, {
      ...DRAFT,
      identity: { operationRef: NEXT_OPERATION }
    })).toBe(false);
  });
});
