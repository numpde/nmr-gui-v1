// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { JOB_CREATE_RESPONSE_SCHEMA_ID } from "../../../src/api/contract";
import { requireJobDescription } from "../../../src/api/job-description";
import { requireJobRef } from "../../../src/api/job-ref";
import { requireOperationRef } from "../../../src/api/operation-ref";
import { requireSha256Fingerprint } from "../../../src/api/sha256-fingerprint";
import {
  JobCreatePanel,
  type JobCreatePanelActions
} from "../../../src/features/workspace/JobCreatePanel";
import {
  jobCreatePanelModel,
  type JobCreatePanelModelInput
} from "../../../src/features/workspace/job-create-panel-model";
import type {
  JobCreateWorkflow,
  PreparedJobCreateAttempt
} from "../../../src/features/workspace/job-create-workflow";
import { analysisKindRef, principalRef, projectRef } from "../helpers/public-api-refs";
import { testJobSpecification } from "../helpers/job-specification";

const ACTOR = principalRef("principal:one");
const PROJECT = projectRef("project:alpha");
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
  description: requireJobDescription(
    "observed Job description",
    ATTEMPT.draft.description
  ),
  jobRef: ATTEMPT.draft.identity.jobRef,
  operationRef: ATTEMPT.draft.identity.operationRef,
  projectRef: PROJECT,
  requestFingerprint: COMMITTED.response.requestFingerprint,
  specificationFingerprint: COMMITTED.response.specificationFingerprint,
  state: "submitted" as const
};

function model(
  workflow: JobCreateWorkflow = { tag: "editing", draft: DRAFT },
  changes: Partial<JobCreatePanelModelInput> = {}
) {
  return jobCreatePanelModel({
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
  });
}

function actions(
  changes: Partial<JobCreatePanelActions> = {}
): JobCreatePanelActions {
  return {
    onDescriptionChange: vi.fn(),
    onSpecificationChange: vi.fn(),
    onRetrySameSubmission: vi.fn(),
    onCheckReference: vi.fn(),
    onCancelPreparation: vi.fn(),
    onStopWaiting: vi.fn(),
    onStopTracking: vi.fn(),
    onResumeTracking: vi.fn(),
    onStartDifferentSubmission: vi.fn(),
    onStartNewSubmission: vi.fn(),
    onOpenCreatedJob: vi.fn(),
    onSubmit: vi.fn(),
    ...changes
  };
}

afterEach(cleanup);

describe("JobCreatePanel", () => {
  it("emits description and specification strings", () => {
    const onDescriptionChange = vi.fn();
    const onSpecificationChange = vi.fn();
    render(<JobCreatePanel
      model={model()}
      actions={actions({ onDescriptionChange, onSpecificationChange })}
    />);
    fireEvent.change(screen.getByLabelText("Job description"), {
      target: { value: "Updated description" }
    });
    fireEvent.change(screen.getByLabelText("Analysis input"), {
      target: { value: "Updated input" }
    });
    expect(onDescriptionChange).toHaveBeenCalledWith("Updated description");
    expect(onSpecificationChange).toHaveBeenCalledWith("Updated input");
  });

  it("emits edits for a rejected submission", () => {
    const onDescriptionChange = vi.fn();
    const onSpecificationChange = vi.fn();
    const rejected: JobCreateWorkflow = {
      tag: "rejected",
      attempt: ATTEMPT,
      rejection: { httpStatus: 409, title: "Conflict" }
    };
    render(<JobCreatePanel
      model={model(rejected)}
      actions={actions({ onDescriptionChange, onSpecificationChange })}
    />);
    fireEvent.change(screen.getByLabelText("Job description"), {
      target: { value: "Revised description" }
    });
    fireEvent.change(screen.getByLabelText("Analysis input"), {
      target: { value: "Revised input" }
    });
    expect(onDescriptionChange).toHaveBeenCalledWith("Revised description");
    expect(onSpecificationChange).toHaveBeenCalledWith("Revised input");
  });

  it("admits only the ready Create Job command", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const { rerender } = render(<JobCreatePanel
      model={model()}
      actions={actions({ onSubmit })}
    />);
    await user.click(screen.getByRole("button", { name: "Create job" }));
    expect(onSubmit).toHaveBeenCalledOnce();

    rerender(<JobCreatePanel
      model={model(undefined, {
        start: { status: "blocked", reason: "project-required" }
      })}
      actions={actions({ onSubmit })}
    />);
    const blocked = screen.getByRole("button", { name: "Create job" });
    expect(blocked.getAttribute("aria-disabled")).toBe("true");
    expect(blocked.getAttribute("aria-describedby"))
      .toBe("job-create-admission-status");
    await user.click(blocked);
    expect(onSubmit).toHaveBeenCalledOnce();
    expect(screen.getByRole("status").textContent).toBe("No project selected.");
  });

  it("routes signing cancellation and waiting stop", async () => {
    const user = userEvent.setup();
    const onCancelPreparation = vi.fn();
    const onStopWaiting = vi.fn();
    const signing: JobCreateWorkflow = {
      tag: "signing",
      attempt: ATTEMPT,
      resume: { tag: "editing" }
    };
    const { rerender } = render(<JobCreatePanel
      model={model(signing)}
      actions={actions({ onCancelPreparation, onStopWaiting })}
    />);
    expect(screen.getByRole("button", { name: "Create job" }).getAttribute(
      "aria-busy"
    )).toBe("true");
    await user.click(screen.getByRole("button", { name: "Cancel preparation" }));
    expect(onCancelPreparation).toHaveBeenCalledOnce();

    rerender(<JobCreatePanel
      model={model({ ...signing, tag: "awaiting-confirmation" })}
      actions={actions({ onCancelPreparation, onStopWaiting })}
    />);
    await user.click(screen.getByRole("button", { name: "Stop waiting" }));
    expect(onStopWaiting).toHaveBeenCalledOnce();
  });

  it("routes unconfirmed retry and pause actions", async () => {
    const user = userEvent.setup();
    const onRetrySameSubmission = vi.fn();
    const onStopTracking = vi.fn();
    const unconfirmed: Extract<JobCreateWorkflow, { tag: "unconfirmed" }> = {
      tag: "unconfirmed",
      attempt: ATTEMPT,
      uncertainty: { cause: "timeout", message: "Submission is unknown." }
    };
    render(<JobCreatePanel
      model={model(unconfirmed, {
        retry: { status: "ready", workflow: unconfirmed },
        observation: {
          status: "failure",
          attempt: ATTEMPT,
          message: "Check failed."
        }
      })}
      actions={actions({ onRetrySameSubmission, onStopTracking })}
    />);
    await user.click(screen.getByRole("button", {
      name: "Retry same submission"
    }));
    await user.click(screen.getByRole("button", { name: "Pause recovery" }));
    expect(onRetrySameSubmission).toHaveBeenCalledOnce();
    expect(onStopTracking).toHaveBeenCalledOnce();
  });

  it("routes not-tracked recovery actions", async () => {
    const user = userEvent.setup();
    const onCheckReference = vi.fn();
    const onResumeTracking = vi.fn();
    const onStartDifferentSubmission = vi.fn();
    const recovery: JobCreateWorkflow = {
      tag: "not-tracked",
      attempt: ATTEMPT,
      uncertainty: { cause: "timeout", message: "Submission is unknown." }
    };
    render(<JobCreatePanel
      model={model(recovery, {
        observationDecision: { status: "ready", attempt: ATTEMPT }
      })}
      actions={actions({
        onCheckReference,
        onResumeTracking,
        onStartDifferentSubmission
      })}
    />);
    await user.click(screen.getByRole("button", { name: "Check again" }));
    await user.click(screen.getByRole("button", {
      name: "Resume same submission"
    }));
    await user.click(screen.getByRole("button", {
      name: "Start different submission"
    }));
    expect(onCheckReference).toHaveBeenCalledOnce();
    expect(onResumeTracking).toHaveBeenCalledOnce();
    expect(onStartDifferentSubmission).toHaveBeenCalledOnce();
  });

  it("routes collision, committed, observed, and rejected actions", async () => {
    const user = userEvent.setup();
    const onStartDifferentSubmission = vi.fn();
    const onOpenCreatedJob = vi.fn();
    const onStartNewSubmission = vi.fn();
    const onRetrySameSubmission = vi.fn();
    const shared = actions({
      onStartDifferentSubmission,
      onOpenCreatedJob,
      onStartNewSubmission,
      onRetrySameSubmission
    });
    const collision: JobCreateWorkflow = {
      tag: "collision",
      attempt: ATTEMPT,
      snapshot: SNAPSHOT
    };
    const { rerender } = render(<JobCreatePanel
      model={model(collision)}
      actions={shared}
    />);
    await user.click(screen.getByRole("button", {
      name: "Start different submission"
    }));
    expect(onStartDifferentSubmission).toHaveBeenCalledOnce();

    rerender(<JobCreatePanel model={model(COMMITTED)} actions={shared} />);
    await user.click(screen.getByRole("button", { name: "Open created Job" }));
    await user.click(screen.getByRole("button", { name: "Start new submission" }));
    expect(onOpenCreatedJob).toHaveBeenCalledOnce();
    expect(onStartNewSubmission).toHaveBeenCalledOnce();

    rerender(<JobCreatePanel
      model={model({ tag: "observed", attempt: ATTEMPT, snapshot: SNAPSHOT })}
      actions={shared}
    />);
    await user.click(screen.getByRole("button", { name: "Start new submission" }));
    expect(onStartNewSubmission).toHaveBeenCalledTimes(2);

    const rejected: Extract<JobCreateWorkflow, { tag: "rejected" }> = {
      tag: "rejected",
      attempt: ATTEMPT,
      rejection: { httpStatus: 409, title: "Conflict" }
    };
    rerender(<JobCreatePanel
      model={model(rejected, {
        retry: { status: "ready", workflow: rejected }
      })}
      actions={shared}
    />);
    await user.click(screen.getByRole("button", {
      name: "Try same submission again"
    }));
    expect(onRetrySameSubmission).toHaveBeenCalledOnce();
  });

  it("disables opening a committed Job outside the current Project", () => {
    render(<JobCreatePanel
      model={model(COMMITTED, { currentProjectRef: null })}
      actions={actions()}
    />);
    expect((screen.getByRole("button", {
      name: "Open created Job"
    }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("renders committed and observed result facts", () => {
    const { rerender } = render(<JobCreatePanel
      model={model(COMMITTED)}
      actions={actions()}
    />);
    expect(screen.getAllByText("Submitted (201): job:one").length)
      .toBeGreaterThan(0);
    expect(screen.getByText(COMMITTED.response.specificationFingerprint))
      .toBeTruthy();

    const observed: JobCreateWorkflow = {
      tag: "observed",
      attempt: ATTEMPT,
      snapshot: SNAPSHOT
    };
    rerender(<JobCreatePanel model={model(observed)} actions={actions()} />);
    expect(screen.getByText("Submitted")).toBeTruthy();
  });

  it("moves focus after owned transitions and returns it to editing", () => {
    const sharedActions = actions();
    const recovery: JobCreateWorkflow = {
      tag: "not-tracked",
      attempt: ATTEMPT,
      uncertainty: { cause: "timeout", message: "Submission is unknown." }
    };
    const { rerender } = render(<JobCreatePanel
      model={model(recovery)}
      actions={sharedActions}
    />);
    const different = screen.getByRole("button", {
      name: "Start different submission"
    });
    different.focus();
    rerender(<JobCreatePanel model={model()} actions={sharedActions} />);
    expect(document.activeElement).toBe(screen.getByLabelText("Analysis input"));

    const create = screen.getByRole("button", { name: "Create job" });
    create.focus();
    rerender(<JobCreatePanel
      model={model({ tag: "signing", attempt: ATTEMPT, resume: { tag: "editing" } })}
      actions={sharedActions}
    />);
    expect(document.activeElement).toBe(screen.getByRole("button", {
      name: "Cancel preparation"
    }));
  });

  it("does not steal focus from outside the action group", () => {
    const external = document.createElement("button");
    external.textContent = "Outside";
    document.body.append(external);
    const rendered = render(<JobCreatePanel
      model={model()}
      actions={actions()}
    />);
    external.focus();
    rendered.rerender(<JobCreatePanel
      model={model({ tag: "signing", attempt: ATTEMPT, resume: { tag: "editing" } })}
      actions={actions()}
    />);
    expect(document.activeElement).toBe(external);
    external.remove();
  });

  it("does not steal focus from the analysis editor", () => {
    const rendered = render(<JobCreatePanel
      model={model()}
      actions={actions()}
    />);
    const editor = screen.getByLabelText("Analysis input");
    editor.focus();
    rendered.rerender(<JobCreatePanel
      model={model({
        tag: "signing",
        attempt: ATTEMPT,
        resume: { tag: "editing" }
      })}
      actions={actions()}
    />);
    expect(document.activeElement).toBe(editor);
  });

  it("focuses malformed retry status instead of its disabled action", () => {
    const sharedActions = actions();
    const rendered = render(<JobCreatePanel
      model={model()}
      actions={sharedActions}
    />);
    screen.getByRole("button", { name: "Create job" }).focus();
    const malformedAttempt = { ...ATTEMPT, url: "not a URL" };
    const rejected: Extract<JobCreateWorkflow, { tag: "rejected" }> = {
      tag: "rejected",
      attempt: malformedAttempt,
      rejection: { httpStatus: 409, title: "Conflict" }
    };
    rendered.rerender(<JobCreatePanel
      model={model(rejected, {
        retry: { status: "ready", workflow: rejected }
      })}
      actions={sharedActions}
    />);
    expect(document.activeElement?.textContent).toBe(
      "This preserved submission has invalid API-origin information. Start a different submission."
    );
  });
});
