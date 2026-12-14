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
  analysisKindSelection: { ref: ANALYSIS_KIND },
  description: DESCRIPTION,
  specification: SPECIFICATION
};
const ATTEMPT: PreparedJobCreateAttempt = {
  actorRef: ACTOR,
  analysisKindSelection: DRAFT.analysisKindSelection,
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

function preparedFor(workflow: Extract<JobCreateWorkflow, { tag: "editing" }>): PreparedJobCreateAttempt {
  return { ...ATTEMPT, analysisKindSelection: workflow.draft.analysisKindSelection };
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
  it("owns its initial kind selection without freezing the caller's object", () => {
    const selection = { ref: ANALYSIS_KIND };
    const controller = createJobCreateController(initial({ tag: "editing", draft: { ...DRAFT, analysisKindSelection: selection } }));
    const workflow = controller.read().workflow;
    if (workflow.tag !== "editing") throw new Error("Expected editing state.");
    expect(Object.isFrozen(selection)).toBe(false);
    expect(workflow.draft.analysisKindSelection).not.toBe(selection);
    expect(Object.isFrozen(workflow.draft.analysisKindSelection)).toBe(true);
  });

  it("rejects restored selection authority that disagrees with the prepared request", () => {
    expect(() => createJobCreateController(initial({ tag: "rejected", rejection: { httpStatus: 400, title: "Rejected" },
      attempt: { ...ATTEMPT, analysisKindSelection: { ref: analysisKindRef("other") } } })))
      .toThrow(/selected Analysis kind differs from the prepared request/u);
  });

  it("keeps kind selection identity across text edits and changes it on kind selection", () => {
    const controller = createJobCreateController(initial());
    const first = controller.read().workflow;
    if (first.tag !== "editing") throw new Error("Expected editing state.");
    const edited = controller.editUserDraft(first, { description: "Updated" }, () => IDENTITY)!;
    expect(edited.draft.analysisKindSelection).toBe(first.draft.analysisKindSelection);
    const same = controller.setAnalysisKind(edited, ANALYSIS_KIND, () => IDENTITY)!;
    expect(same.draft.analysisKindSelection).not.toBe(edited.draft.analysisKindSelection);
    const other = controller.setAnalysisKind(same, analysisKindRef("other"), () => IDENTITY)!;
    const returned = controller.setAnalysisKind(other, ANALYSIS_KIND, () => IDENTITY)!;
    expect(other.draft.analysisKindSelection).not.toBe(edited.draft.analysisKindSelection);
    expect(returned.draft.analysisKindSelection).not.toBe(edited.draft.analysisKindSelection);
    expect(returned.draft.description).toBe("Updated");
    const discarded = controller.discardDraft(returned, IDENTITY)!;
    expect(discarded.draft.analysisKindSelection).not.toBe(returned.draft.analysisKindSelection);
    const derived = controller.deriveDraft(discarded, {
      analysisKindRef: ANALYSIS_KIND, description: "Derived", specification: "Derived input"
    }, IDENTITY)!;
    expect(derived.draft.analysisKindSelection).not.toBe(discarded.draft.analysisKindSelection);
  });

  it("does not sign an attempt prepared before selecting away and back", () => {
    const controller = createJobCreateController(initial());
    const first = controller.read().workflow;
    if (first.tag !== "editing") throw new Error("Expected editing state.");
    const prepared = preparedFor(first);
    const other = controller.setAnalysisKind(first, analysisKindRef("other"), () => IDENTITY)!;
    const returned = controller.setAnalysisKind(other, ANALYSIS_KIND, () => IDENTITY)!;
    expect(controller.beginSigning(returned, prepared)).toBeUndefined();
    expect(controller.beginSigning(returned, { ...prepared, analysisKindSelection: { ref: analysisKindRef("other") } })).toBeUndefined();
  });

  it("returns the exact accepted kind selection after a reentrant replacement", () => {
    const controller = createJobCreateController(initial());
    const first = controller.read().workflow;
    if (first.tag !== "editing") throw new Error("Expected editing state.");
    let replaced = false;
    controller.subscribe(() => {
      const current = controller.read().workflow;
      if (!replaced && current.tag === "editing" && current.draft.analysisKindSelection.ref === analysisKindRef("other")) {
        replaced = true;
        controller.setAnalysisKind(current, ANALYSIS_KIND, () => IDENTITY);
      }
    });
    const accepted = controller.setAnalysisKind(first, analysisKindRef("other"), () => IDENTITY)!;
    expect(accepted.draft.analysisKindSelection.ref).toBe("other");
    expect(controller.read().workflow).toMatchObject({ draft: { analysisKindSelection: { ref: ANALYSIS_KIND } } });
  });

  it.each(["draft", "signing", "commit"] as const)(
    "returns its accepted %s snapshot when an observer publishes a newer workflow",
    command => {
      const controller = createJobCreateController(initial());
      const editing = controller.read().workflow;
      if (editing.tag !== "editing") throw new Error("Expected editing state.");
      let invoke: () => JobCreateWorkflow | undefined;
      if (command === "draft") {
        invoke = () => controller.editUserDraft(editing, { description: "Accepted edit" }, () => IDENTITY);
      } else if (command === "signing") {
        invoke = () => controller.beginSigning(editing, preparedFor(editing));
      } else {
        const signing = controller.beginSigning(editing, preparedFor(editing))!;
        const awaiting = controller.recordHandoff(signing)!;
        invoke = () => controller.recordSettled(awaiting, committedResult());
      }
      let acceptedSnapshot: JobCreateWorkflow | undefined;
      controller.subscribe(() => {
        if (acceptedSnapshot !== undefined) return;
        const observed = controller.read().workflow;
        acceptedSnapshot = observed;
        if (observed.tag === "editing") {
          controller.setAnalysisKind(observed, analysisKindRef("other"), () => IDENTITY);
        } else if (observed.tag === "signing") {
          controller.recordSigningFailure(observed, "Observer replaced signing");
        } else if (observed.tag === "committed") {
          controller.startNew(observed, { operationRef: NEXT_OPERATION });
        } else {
          throw new Error("Unexpected observed test workflow");
        }
      });
      const accepted = invoke();
      expect(accepted).toBe(acceptedSnapshot);
      expect(controller.read().workflow).not.toBe(acceptedSnapshot);
      expect(Object.isFrozen(accepted)).toBe(true);
    }
  );

  it("restores the submitted kind after signing failure without changing request evidence", () => {
    const controller = createJobCreateController(initial());
    const editing = controller.read().workflow;
    if (editing.tag !== "editing") throw new Error("Expected editing state.");
    const signing = controller.beginSigning(editing, preparedFor(editing))!;
    const restored = controller.recordSigningFailure(signing, "Signing failed.");
    expect(restored).toMatchObject({ tag: "editing", draft: { analysisKindSelection: { ref: ANALYSIS_KIND } } });
    expect(restored?.tag === "editing" && restored.draft.analysisKindSelection).toBe(editing.draft.analysisKindSelection);
    expect(signing.attempt.draft.analysisKindRef).toBe(ANALYSIS_KIND);
    expect(signing.attempt.body).toBe(ATTEMPT.body);
  });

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

  it("clears drafts across credentials and retains them across API-origin changes", () => {
    const preserved = createJobCreateController(initial());
    preserved.resetForContext(
      "origin-change",
      () => ({ operationRef: NEXT_OPERATION })
    );
    expect(preserved.read().workflow).toMatchObject({
      tag: "editing",
      draft: {
        identity: IDENTITY,
        analysisKindSelection: { ref: null },
        description: DESCRIPTION,
        specification: SPECIFICATION
      }
    });

    const discarded = createJobCreateController(initial());
    discarded.resetForContext(
      "credential-change",
      () => ({ operationRef: NEXT_OPERATION })
    );
    expect(discarded.read().workflow).toEqual({
      tag: "editing",
      draft: {
        identity: { operationRef: NEXT_OPERATION },
        analysisKindSelection: { ref: null },
        description: "",
        specification: ""
      }
    });
  });

  it("runs initial submission through signing, handoff, and committed receipt", () => {
    const controller = createJobCreateController(initial());
    const editing = controller.read().workflow;
    if (editing.tag !== "editing") throw new Error("Expected editing state.");
    const signing = controller.beginSigning(editing, preparedFor(editing));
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
    const signing = controller.beginSigning(editing, preparedFor(editing))!;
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
    const signing = seed.beginSigning(editing, preparedFor(editing))!;
    const awaiting = seed.recordHandoff(signing)!;
    const committed = seed.recordSettled(awaiting, committedResult())!;
    if (committed.tag !== "committed") throw new Error("Expected committed state.");
    const reading = seed.beginCommittedRead(committed)!;
    expect(reading.attempt.analysisKindSelection).toBe(committed.attempt.analysisKindSelection);
    const read = seed.recordCommittedReadSuccess(reading)!;
    expect(read.attempt.analysisKindSelection).toBe(committed.attempt.analysisKindSelection);
    const next = seed.startNew(read, { operationRef: NEXT_OPERATION });
    expect(next).toMatchObject({
      tag: "editing",
      draft: { identity: { operationRef: NEXT_OPERATION } }
    });
    expect(next?.draft.analysisKindSelection).not.toBe(committed.attempt.analysisKindSelection);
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
      draft: { analysisKindSelection: { ref: ANALYSIS_KIND }, description: source.description,
        specification: source.specification, identity: { operationRef: NEXT_OPERATION } }
    });
    expect(controller.deriveDraft(candidate, source, IDENTITY)).toBeUndefined();
    if (derived === undefined) throw new Error("Expected derived draft.");
    expect(controller.discardDraft(derived, IDENTITY)).toMatchObject({
      tag: "editing",
      draft: {
        identity: IDENTITY,
        analysisKindSelection: { ref: ANALYSIS_KIND },
        description: "",
        specification: ""
      }
    });
  });

  it("returns the derived draft it published even if a subscriber selects another kind", () => {
    const controller = createJobCreateController();
    const candidate = controller.read().workflow;
    if (candidate.tag !== "editing") throw new Error("Expected editing state.");
    let replaced = false;
    controller.subscribe(() => {
      const current = controller.read().workflow;
      if (!replaced && current.tag === "editing" && current.draft.description === "Copied") {
        replaced = true;
        controller.setAnalysisKind(current, analysisKindRef("other"), () => IDENTITY);
      }
    });

    const derived = controller.deriveDraft(candidate, { analysisKindRef: ANALYSIS_KIND, description: "Copied", specification: "Input" }, IDENTITY)!;

    expect(derived.draft.analysisKindSelection.ref).toBe(ANALYSIS_KIND);
    expect(controller.read().workflow).toMatchObject({ draft: { analysisKindSelection: { ref: "other" } } });
  });

  it("rejects active workflow snapshots as controller initial state", () => {
    expect(() => createJobCreateController(initial({
      tag: "signing",
      attempt: ATTEMPT,
      resume: { tag: "editing" }
    }))).toThrow(/cannot start with active signing/u);
  });
});
