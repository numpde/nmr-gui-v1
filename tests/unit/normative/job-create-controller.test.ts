import { describe, expect, it } from "vitest";

import {
  JOB_CREATE_RESPONSE_SCHEMA_ID
} from "../../../src/api/job-create";
import { requireJobDescription } from "../../../src/api/job-description";
import { requireJobRef } from "../../../src/api/job-ref";
import { requireOperationRef } from "../../../src/api/operation-ref";
import { requireSha256Fingerprint } from "../../../src/api/sha256-fingerprint";
import {
  createJobCreateController,
  type JobCreateControllerState
} from "../../../src/features/workspace/job-create-controller";
import type {
  JobCreateDraft,
  JobCreateIdentity,
  JobCreateWorkflow,
  PreparedJobCreateAttempt
} from "../../../src/features/workspace/job-create-workflow";
import { analysisKindRef, principalRef, projectRef } from "../helpers/public-api-refs";
import { testJobSpecification } from "../helpers/job-specification";

const ACTOR = principalRef("principal:one");
const PROJECT = projectRef("project:alpha");
const ANALYSIS_KIND = analysisKindRef("nmr");
const OPERATION = requireOperationRef("test operation", "operation:one");
const NEXT_OPERATION = requireOperationRef("test operation", "operation:two");
const JOB = requireJobRef("test Job", "job:server-assigned");
const DESCRIPTION = requireJobDescription("test description", "Proton calculation");
const SPECIFICATION = testJobSpecification("1H NMR");
const REQUEST_FINGERPRINT = requireSha256Fingerprint(
  "request fingerprint",
  `sha256:${"a".repeat(64)}`
);
const SPECIFICATION_FINGERPRINT = requireSha256Fingerprint(
  "specification fingerprint",
  `sha256:${"b".repeat(64)}`
);
const IDENTITY: JobCreateIdentity = { operationRef: OPERATION };
const DRAFT: JobCreateDraft = {
  identity: IDENTITY,
  analysisKindRef: ANALYSIS_KIND,
  description: DESCRIPTION,
  specification: SPECIFICATION
};
const ATTEMPT: PreparedJobCreateAttempt = {
  actorRef: ACTOR,
  draft: {
    identity: IDENTITY,
    analysisKindRef: ANALYSIS_KIND,
    description: DESCRIPTION,
    specification: SPECIFICATION
  },
  projectRef: PROJECT,
  body: "{}",
  url: "https://api.example.test/v1/jobs"
};

function initial(workflow: JobCreateWorkflow = { tag: "editing", draft: DRAFT }): JobCreateControllerState {
  return { workflow };
}

function committedResult() {
  return {
    status: "committed" as const,
    httpStatus: 201 as const,
    response: {
      schemaId: JOB_CREATE_RESPONSE_SCHEMA_ID,
      submitterRef: ACTOR,
      analysisKindRef: ANALYSIS_KIND,
      createdAt: "2026-08-02T00:00:00Z",
      jobRef: JOB,
      operationRef: OPERATION,
      projectRef: PROJECT,
      replayed: false,
      requestFingerprint: REQUEST_FINGERPRINT,
      specificationFingerprint: SPECIFICATION_FINGERPRINT
    }
  };
}

describe("Job-create controller", () => {
  it("publishes one immutable workflow state and ignores stale candidates", () => {
    const controller = createJobCreateController(initial());
    const editing = controller.read().workflow;
    if (editing.tag !== "editing") throw new Error("Expected editing state.");
    const changed = controller.editUserDraft(
      editing,
      { description: "Revised" },
      () => ({ operationRef: NEXT_OPERATION })
    );
    expect(changed?.tag).toBe("editing");
    expect(controller.editUserDraft(editing, { description: "stale" }, () => IDENTITY))
      .toBeUndefined();
    expect(controller.read().workflow).toBe(changed);
  });

  it("discards a credential-scoped draft only when transition policy requires it", () => {
    const preserved = createJobCreateController(initial());
    preserved.resetForContext(
      "credential-change",
      () => ({ operationRef: NEXT_OPERATION })
    );
    expect(preserved.read().workflow).toMatchObject({
      tag: "editing",
      draft: {
        identity: IDENTITY,
        analysisKindRef: null,
        description: DESCRIPTION,
        specification: SPECIFICATION
      }
    });

    const discarded = createJobCreateController(initial());
    discarded.resetForContext(
      "credential-change",
      () => ({ operationRef: NEXT_OPERATION }),
      { discardUserDraft: true }
    );
    expect(discarded.read().workflow).toEqual({
      tag: "editing",
      draft: {
        identity: { operationRef: NEXT_OPERATION },
        analysisKindRef: null,
        description: "",
        specification: ""
      }
    });
  });

  it("runs initial submission through signing, handoff, and committed receipt", () => {
    const controller = createJobCreateController(initial());
    const editing = controller.read().workflow;
    if (editing.tag !== "editing") throw new Error("Expected editing state.");
    const signing = controller.beginSigning(editing, ATTEMPT);
    expect(signing?.tag).toBe("signing");
    if (signing === undefined) throw new Error("Expected signing.");
    const awaiting = controller.recordHandoff(signing);
    expect(awaiting?.tag).toBe("awaiting-confirmation");
    if (awaiting === undefined) throw new Error("Expected awaiting state.");
    const committed = controller.recordSettled(awaiting, committedResult());
    expect(committed).toMatchObject({
      tag: "committed",
      response: { jobRef: JOB, operationRef: OPERATION }
    });
    expect(controller.read().workflow).toBe(committed);
  });

  it("preserves the exact attempt when an outcome becomes uncertain and retries it", () => {
    const controller = createJobCreateController(initial());
    const editing = controller.read().workflow;
    if (editing.tag !== "editing") throw new Error("Expected editing state.");
    const signing = controller.beginSigning(editing, ATTEMPT)!;
    const awaiting = controller.recordHandoff(signing)!;
    const uncertain = controller.stopWaiting(awaiting)!;
    expect(uncertain.attempt).toEqual(ATTEMPT);

    const retry = controller.beginRetry(uncertain, {
      apiOrigin: "https://api.example.test",
      actorRef: ACTOR,
      credentialImportRunning: false
    });
    expect(retry?.tag).toBe("signing");
    expect(retry?.attempt).toStrictEqual(uncertain.attempt);
    expect(retry?.resume.tag).toBe("unconfirmed");
  });

  it("blocks exact retry when the preserved attempt authority does not match", () => {
    const uncertain: Extract<JobCreateWorkflow, { tag: "unconfirmed" }> = {
      tag: "unconfirmed",
      attempt: ATTEMPT,
      uncertainty: { cause: "network-error", message: "unknown" }
    };
    const controller = createJobCreateController(initial(uncertain));
    const current = controller.read().workflow;
    if (current.tag !== "unconfirmed") throw new Error("Expected unconfirmed state.");
    expect(controller.beginRetry(current, {
      apiOrigin: "https://other.example.test",
      actorRef: ACTOR,
      credentialImportRunning: false
    })).toBeUndefined();
    expect(controller.read().workflow).toBe(current);
  });

  it("starts a new submission from a committed receipt with a new operation reference", () => {
    const seed = createJobCreateController(initial());
    const editing = seed.read().workflow;
    if (editing.tag !== "editing") throw new Error("Expected editing state.");
    const signing = seed.beginSigning(editing, ATTEMPT)!;
    const awaiting = seed.recordHandoff(signing)!;
    const committed = seed.recordSettled(awaiting, committedResult())!;
    if (committed.tag !== "committed") throw new Error("Expected committed state.");

    const next = seed.startNew(committed, { operationRef: NEXT_OPERATION });
    expect(next).toMatchObject({
      tag: "editing",
      draft: { identity: { operationRef: NEXT_OPERATION } }
    });
  });

  it("derives and discards one exact draft atomically", () => {
    const controller = createJobCreateController(initial());
    const candidate = controller.read().workflow;
    if (candidate.tag !== "editing") throw new Error("Expected editing state.");
    const source = {
      analysisKindRef: ANALYSIS_KIND,
      description: "Copied description",
      specification: "Copied analysis input"
    };

    const derived = controller.deriveDraft(candidate, source, {
      operationRef: NEXT_OPERATION
    });

    expect(derived).toMatchObject({
      tag: "editing",
      draft: { ...source, identity: { operationRef: NEXT_OPERATION } }
    });
    expect(controller.deriveDraft(candidate, source, IDENTITY)).toBeUndefined();
    if (derived === undefined) throw new Error("Expected derived draft.");
    expect(controller.discardDraft(derived, IDENTITY)).toMatchObject({
      tag: "editing",
      draft: {
        identity: IDENTITY,
        analysisKindRef: ANALYSIS_KIND,
        description: "",
        specification: ""
      }
    });
  });

  it("rejects active workflow snapshots as controller initial state", () => {
    expect(() => createJobCreateController(initial({
      tag: "signing",
      attempt: ATTEMPT,
      resume: { tag: "editing" }
    }))).toThrow(/cannot start with active signing/u);
  });
});
