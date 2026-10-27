import { JOB_CREATE_OPERATION } from "../../../src/api/job-create";
// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { buildUnsignedJobCreateBody, runJobCreate } from "../../../src/api/job-create";
import { recordJobCreateResult } from "../../../src/features/workspace/job-create-workflow";
import { publicProblemResponse } from "../helpers/public-problem-response";
import { signedTestPost } from "../helpers/signed-request";

import {
  JOB_CREATE_RESPONSE_SCHEMA_ID
} from "../../../src/api/job-create";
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
  type JobCreatePanelModelInput,
  type JobCreatePanelMode
} from "../../../src/features/workspace/job-create-panel-model";
import type {
  JobCreateWorkflow,
  PreparedJobCreateAttempt
} from "../../../src/features/workspace/job-create-workflow";
import { analysisKindRef, principalRef, projectRef } from "../helpers/public-api-refs";
import { testJobSpecification } from "../helpers/job-specification";

const ACTOR = principalRef("principal:one");
const PROJECT = projectRef("project:alpha");
const OPERATION = requireOperationRef("test operation", "operation:one");
const ANALYSIS_KIND = analysisKindRef("nmr");
const JOB = requireJobRef("server Job", `job:${"a".repeat(64)}`);
const DESCRIPTION = requireJobDescription("test description", "Proton calculation");
const SPECIFICATION = testJobSpecification("1H NMR");
const DRAFT = Object.freeze({
  identity: Object.freeze({ operationRef: OPERATION }),
  analysisKindRef: ANALYSIS_KIND,
  description: DESCRIPTION,
  specification: SPECIFICATION
});
const ATTEMPT: PreparedJobCreateAttempt = Object.freeze({
  actorRef: ACTOR,
  draft: DRAFT,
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

function model(
  workflow: JobCreateWorkflow = { tag: "editing", draft: DRAFT },
  changes: Partial<JobCreatePanelModelInput> = {}
) {
  return jobCreatePanelModel({
    workflow,
    retry: { status: "unavailable" },
    start: { status: "ready" },
    selectedProjectRef: PROJECT,
    currentProjectRef: PROJECT,
    ...changes
  });
}

function actions(changes: Partial<JobCreatePanelActions> = {}): JobCreatePanelActions {
  return {
    onDescriptionChange: vi.fn(),
    onSpecificationChange: vi.fn(),
    onRetrySameSubmission: vi.fn(),
    onCancelPreparation: vi.fn(),
    onStopWaiting: vi.fn(),
    onStartNewSubmission: vi.fn(),
    onReadCommittedJob: vi.fn(),
    onSubmit: vi.fn(),
    ...changes
  };
}

afterEach(cleanup);

describe("JobCreatePanel", () => {
  const unconfirmed: Extract<JobCreateWorkflow, { tag: "unconfirmed" }> = {
    tag: "unconfirmed", attempt: ATTEMPT,
    uncertainty: { cause: "network-error", message: "Outcome unknown." }
  };
  const rejected: Extract<JobCreateWorkflow, { tag: "rejected" }> = {
    tag: "rejected", attempt: ATTEMPT,
    rejection: { httpStatus: 409, title: "Conflict" }
  };
  const actionStates = {
    editing: model(),
    signing: model({ tag: "signing", attempt: ATTEMPT, resume: { tag: "editing" } }),
    "awaiting-confirmation": model({
      tag: "awaiting-confirmation", attempt: ATTEMPT, resume: { tag: "editing" }
    }),
    unconfirmed: model(unconfirmed, { retry: { status: "ready", workflow: unconfirmed } }),
    rejected: model(rejected, { retry: { status: "ready", workflow: rejected } }),
    committed: model(COMMITTED)
  } satisfies Record<JobCreatePanelMode["kind"], ReturnType<typeof model>>;

  it.each(Object.entries(actionStates))(
    "uses named symbols without word labels for every %s action",
    (_state, panelModel) => {
      const { container } = render(<JobCreatePanel model={panelModel} actions={actions()} />);
      const buttons = container.querySelectorAll<HTMLButtonElement>(".workflow-actions button");
      expect(buttons.length).toBeGreaterThan(0);
      for (const button of buttons) {
        const label = button.getAttribute("aria-label");
        expect(label, button.outerHTML).toBeTruthy();
        expect(button.title, label ?? button.outerHTML).toBe(label);
        expect(button.querySelector('[aria-hidden="true"]'), label ?? button.outerHTML).not.toBeNull();
        expect(button.classList.contains("symbol-button"), label ?? button.outerHTML).toBe(true);
      }
    }
  );

  it("shows operation identity before submission", () => {
    render(<JobCreatePanel model={model()} actions={actions()} />);
    expect(screen.getByText("Operation reference")).toBeTruthy();
    expect(screen.getByText(OPERATION)).toBeTruthy();
  });

  it("emits description and specification edits", () => {
    const onDescriptionChange = vi.fn();
    const onSpecificationChange = vi.fn();
    render(<JobCreatePanel
      model={model()}
      actions={actions({ onDescriptionChange, onSpecificationChange })}
    />);
    fireEvent.change(screen.getByLabelText("New Job description"), {
      target: { value: "Updated description" }
    });
    fireEvent.change(screen.getByLabelText("Analysis input"), {
      target: { value: "Updated input" }
    });
    expect(onDescriptionChange).toHaveBeenCalledWith("Updated description");
    expect(onSpecificationChange).toHaveBeenCalledWith("Updated input");
  });

  it("admits only the ready create command", async () => {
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
        start: {
          status: "blocked",
          reason: "project-required"
        }
      })}
      actions={actions({ onSubmit })}
    />);
    const blocked = screen.getByRole("button", { name: "Create job" });
    expect(blocked.getAttribute("aria-disabled")).toBe("true");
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
    await user.click(screen.getByRole("button", { name: "Cancel preparation" }));
    expect(onCancelPreparation).toHaveBeenCalledOnce();

    rerender(<JobCreatePanel
      model={model({ ...signing, tag: "awaiting-confirmation" })}
      actions={actions({ onCancelPreparation, onStopWaiting })}
    />);
    await user.click(screen.getByRole("button", { name: "Stop waiting" }));
    expect(onStopWaiting).toHaveBeenCalledOnce();
  });

  it("returns owned action focus when signing returns to editing", () => {
    const signing: JobCreateWorkflow = {
      tag: "signing",
      attempt: ATTEMPT,
      resume: { tag: "editing" }
    };
    const sharedActions = actions();
    const { rerender } = render(<JobCreatePanel
      model={model(signing)}
      actions={sharedActions}
    />);
    const cancel = screen.getByRole("button", { name: "Cancel preparation" });
    cancel.focus();

    rerender(<JobCreatePanel model={model()} actions={sharedActions} />);

    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Create job" })
    );
  });

  it.each(["verified", "cache-drift", "informative", "fallback"] as const)(
    "keeps exact retry available without duplicating the reported failure: %s", async evidence => {
      const operation = JOB_CREATE_OPERATION;
      let response = publicProblemResponse(operation, 503, {
        type: "urn:nmr-api:problem:mutation-outcome-unconfirmed", detail: "Upstream timed out."
      });
      if (evidence === "cache-drift") response.headers.delete("cache-control");
      if (evidence === "informative") response = new Response(JSON.stringify({
        ...await response.json(), type: "urn:intermediary:problem"
      }), { status: 503, headers: response.headers });
      if (evidence === "fallback") response = new Response("<h1>Proxy error</h1>", { status: 503 });
      const attempt = { ...ATTEMPT, body: buildUnsignedJobCreateBody({ ...DRAFT, projectRef: PROJECT, operationRef: OPERATION }) };
      const result = await runJobCreate({
        ...await signedTestPost(attempt.url, attempt.body), expectedActorRef: ACTOR
      }, vi.fn(async () => response));
      const workflow = recordJobCreateResult({ tag: "awaiting-confirmation", attempt, resume: { tag: "editing" } }, result);
      expect(workflow.tag).toBe("unconfirmed");
      if (workflow.tag !== "unconfirmed") throw new Error("Expected uncertain creation.");
      expect(workflow.attempt).toBe(attempt);
      const retry = vi.fn();
      const { container } = render(<JobCreatePanel model={model(workflow, {
        retry: { status: "ready", workflow }
      })} actions={actions({ onRetrySameSubmission: retry })} />);
      const visible = container.textContent!;
      expect(visible).toContain("Retry the same submission to recover its result.");
      expect(visible).not.toContain("Upstream timed out.");
      expect(visible).not.toContain("Proxy error");
      await userEvent.setup().click(screen.getByRole("button", { name: "Retry same submission" }));
      expect(retry).toHaveBeenCalledOnce();
    }
  );

  it("routes only exact retry for an unconfirmed submission", async () => {
    const user = userEvent.setup();
    const onRetrySameSubmission = vi.fn();
    const unconfirmed: Extract<JobCreateWorkflow, { tag: "unconfirmed" }> = {
      tag: "unconfirmed",
      attempt: ATTEMPT,
      uncertainty: { cause: "network-error", message: "Outcome unknown." }
    };
    render(<JobCreatePanel
      model={model(unconfirmed, {
        retry: { status: "ready", workflow: unconfirmed }
      })}
      actions={actions({ onRetrySameSubmission })}
    />);

    expect(screen.getByText("Retrying uses the original submission details and identifier. A successful retry creates the Job or returns its original creation confirmation, without creating a duplicate.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Retry same submission" }));
    expect(onRetrySameSubmission).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: /reference/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /tracking/i })).toBeNull();
  });

  it("routes rejected exact retry", async () => {
    const user = userEvent.setup();
    const onRetrySameSubmission = vi.fn();
    const rejected: Extract<JobCreateWorkflow, { tag: "rejected" }> = {
      tag: "rejected",
      attempt: ATTEMPT,
      rejection: { httpStatus: 409, title: "Conflict" }
    };
    render(<JobCreatePanel
      model={model(rejected, {
        retry: { status: "ready", workflow: rejected }
      })}
      actions={actions({ onRetrySameSubmission })}
    />);
    await user.click(screen.getByRole("button", { name: "Try same submission again" }));
    expect(onRetrySameSubmission).toHaveBeenCalledOnce();
  });

  it("shows the server-assigned Job only for a committed receipt", async () => {
    const user = userEvent.setup();
    const onReadCommittedJob = vi.fn();
    const onStartNewSubmission = vi.fn();
    render(<JobCreatePanel
      model={model(COMMITTED)}
      actions={actions({ onReadCommittedJob, onStartNewSubmission })}
    />);

    expect(screen.getByText(/Submitted \(201\):/)).toBeTruthy();
    expect(screen.queryByText(JOB)).toBeNull();
    expect(screen.getByLabelText(JOB)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Open created Job" }));
    await user.click(screen.getByRole("button", { name: "Start new submission" }));
    expect(onReadCommittedJob).toHaveBeenCalledOnce();
    expect(onStartNewSubmission).toHaveBeenCalledOnce();
  });
  it("keeps creation confirmed while explaining a failed details read", async () => {
    const read = vi.fn();
    render(<JobCreatePanel model={model({ ...COMMITTED,
      jobRead: { status: "failed", message: "The details request timed out." }
    })} actions={actions({ onReadCommittedJob: read })} />);
    expect(screen.getByText(/Submitted \(201\):/)).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe(
      "Could not load the created Job’s details. The details request timed out."
    );
    expect(screen.queryByRole("button", { name: "Retry same submission" })).toBeNull();
    await userEvent.setup().click(screen.getByRole("button", { name: "Open created Job" }));
    expect(read).toHaveBeenCalledOnce();
  });

});
