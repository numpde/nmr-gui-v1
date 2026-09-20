// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { requireJobRef } from "../../../src/api/job-ref";
import { requireOperationRef } from "../../../src/api/operation-ref";
import {
  SelectedJobDetailsPanel as DetachedSelectedJobDetailsPanel,
  type SelectedJobDetailsPanelActions,
  type SelectedJobDetailsPanelProps
} from "../../../src/features/workspace/SelectedJobDetailsPanel";
import type { SelectedJobManualReadStatus } from "../../../src/features/workspace/workspace-view";
import type {
  JobDescriptionRecoveryView,
  SelectedJobDescriptionUpdateView,
  SelectedJobDetailsPanelModel,
  SelectedJobDetailsView,
  SelectedJobSpecificationView
} from "../../../src/features/workspace/selected-job-details-panel-model";
import {
  analysisKindRef,
  principalRef,
  projectRef
} from "../helpers/public-api-refs";

const JOB = requireJobRef("test Job", "job:one");
const OTHER_JOB = requireJobRef("other Job", "job:other");
const PROJECT = projectRef("project:one");
const ACTOR = principalRef("principal:owner");
const RESOURCE_KEY = "resource:one" as SelectedJobDetailsView["resourceKey"];

function selected(
  changes: Partial<SelectedJobDetailsView> = {}
): SelectedJobDetailsView {
  return {
    resourceKey: RESOURCE_KEY,
    retained: false,
    currentDescription: "Original",
    descriptionUpdateBlocked: false,
    descriptionUpdate: { kind: "none" },
    specification: { kind: "loading", message: "Loading analysis input." },
    facts: {
      jobRef: JOB,
      state: "open",
      createdAt: "2026-08-02T10:00:00Z",
      projectRef: PROJECT,
      analysisKindRef: analysisKindRef("nmr"),
      submitterRef: ACTOR,
      operationRef: requireOperationRef("test operation", "operation:one"),
      requestFingerprint: `sha256:${"a".repeat(64)}`,
      specificationFingerprint: `sha256:${"b".repeat(64)}`
    },
    ...changes
  };
}

function model(
  selectedView: SelectedJobDetailsView | null = selected(),
  unrelatedRecovery: JobDescriptionRecoveryView | null = null
): SelectedJobDetailsPanelModel {
  return { selected: selectedView, unrelatedRecovery };
}

function actions(
  changes: Partial<SelectedJobDetailsPanelActions> = {}
): SelectedJobDetailsPanelActions {
  return {
    onSaveDescription: vi.fn(),
    onCancelDescriptionPreparation: vi.fn(),
    onPauseDescriptionRecovery: vi.fn(),
    onResumeDescriptionRecovery: vi.fn(),
    onDiscardDescriptionRecovery: vi.fn(),
    onReadSpecification: vi.fn(),
    ...changes
  };
}

afterEach(cleanup);

function SelectedJobDetailsPanel(
  props: Omit<
    SelectedJobDetailsPanelProps,
    "manualReadStatus"
  > & Readonly<{
    manualReadStatus?: SelectedJobManualReadStatus;
  }>
) {
  return <DetachedSelectedJobDetailsPanel
    {...props}
    manualReadStatus={props.manualReadStatus ?? "ready"}
  />;
}

describe("SelectedJobDetailsPanel", () => {
  it("renders no selection, detached facts, and specification states", async () => {
    const user = userEvent.setup();
    const onReadSpecification = vi.fn();
    const bound = actions({ onReadSpecification });
    const { rerender } = render(<SelectedJobDetailsPanel
      model={model(null)}
      actions={bound}
    />);
    expect(screen.getByText("No job selected.")).toBeTruthy();

    rerender(<SelectedJobDetailsPanel model={model(selected({
      retained: true,
      specification: { kind: "error", message: "Detail failed." }
    }))} actions={bound} />);
    expect(screen.getByText(/Showing details from the last successful refresh/))
      .toBeTruthy();
    expect(screen.getByText("Detail failed.")).toBeTruthy();
    expect(screen.getByText(JOB)).toBeTruthy();
    expect(screen.getByText("Submitter")).toBeTruthy();
    expect(screen.queryByText("Actor")).toBeNull();
    await user.click(screen.getByRole("button", {
      name: "Try loading analysis input again"
    }));
    expect(onReadSpecification).toHaveBeenCalledOnce();
    rerender(<SelectedJobDetailsPanel
      model={model(selected({
        retained: true,
        specification: { kind: "error", message: "Detail failed." }
      }))}
      actions={bound}
      manualReadStatus="automatic-loading"
    />);
    const blockedRetry = screen.getByRole<HTMLButtonElement>("button", {
      name: "Try loading analysis input again"
    });
    expect(blockedRetry.disabled).toBe(true);
    expect(blockedRetry.getAttribute("aria-busy")).toBe("true");

    const loaded: SelectedJobSpecificationView = {
      kind: "loaded",
      specification: "1H NMR"
    };
    rerender(<SelectedJobDetailsPanel
      model={model(selected({ specification: loaded }))}
      actions={bound}
    />);
    expect((screen.getByLabelText(
      "Selected Job analysis input"
    ) as HTMLTextAreaElement).value).toBe("1H NMR");

    rerender(<SelectedJobDetailsPanel model={model(selected({
      retained: false,
      specification: {
        kind: "conflicted",
        message:
          "Analysis input is unavailable because this Job was returned with conflicting identity details."
      }
    }))} actions={bound} />);
    expect(screen.getByRole("alert").textContent).toContain(
      "conflicting identity details"
    );
  });

  it("emits draft strings and routes save and preparation cancellation", async () => {
    const user = userEvent.setup();
    const onSaveDescription = vi.fn();
    const onCancelDescriptionPreparation = vi.fn();
    const bound = actions({
      onSaveDescription,
      onCancelDescriptionPreparation
    });
    const { rerender } = render(<SelectedJobDetailsPanel
      model={model()}
      actions={bound}
    />);
    fireEvent.change(screen.getByLabelText("Job description"), {
      target: { value: "Changed" }
    });
    await user.click(screen.getByRole("button", { name: "Save description" }));
    expect(onSaveDescription).toHaveBeenCalledWith("Changed");

    rerender(<SelectedJobDetailsPanel model={model(selected({
      descriptionUpdate: { kind: "preparing" }
    }))} actions={bound} />);
    expect(screen.getByRole("button", { name: "Save description" }).getAttribute("aria-busy")).toBe("true");
    const cancel = screen.getByRole("button", { name: "Cancel preparation" });
    expect(cancel.parentElement).toBe(screen.getByRole("button", { name: "Save description" }).parentElement);
    await user.click(cancel);
    expect(onCancelDescriptionPreparation).toHaveBeenCalledOnce();
  });

  it("uses the workspace reporting policy for description feedback", () => {
    const failureMessage = "Description was not saved.";
    const responseFailure: SelectedJobDescriptionUpdateView = {
      kind: "update-failed",
      attemptedDescription: "Changed",
      message: failureMessage
    };
    const view = render(<SelectedJobDetailsPanel
      model={model()}
      actions={actions()}
    />);
    fireEvent.change(screen.getByLabelText("Job description"), {
      target: { value: "Changed" }
    });
    view.rerender(<SelectedJobDetailsPanel
      model={model(selected({ descriptionUpdate: responseFailure }))}
      actions={actions()}
    />);
    expect(screen.queryByText(failureMessage)).toBeNull();

    view.rerender(<SelectedJobDetailsPanel
      model={model(selected({ descriptionUpdate: responseFailure }))}
      actions={actions()}
    />);
    expect(screen.queryByText(failureMessage)).toBeNull();
    expect(screen.getByLabelText("Job description").getAttribute(
      "aria-invalid"
    )).toBeNull();

    view.rerender(<SelectedJobDetailsPanel
      model={model(selected({
        descriptionUpdate: {
          ...responseFailure,
          kind: "input-invalid"
        }
      }))}
      actions={actions()}
    />);
    expect(screen.queryByText(failureMessage)).toBeNull();
    expect(screen.getByLabelText("Job description").getAttribute(
      "aria-invalid"
    )).toBe("true");
  });

  it("routes selected and unrelated recovery commands", async () => {
    const user = userEvent.setup();
    const bound = actions({
      onPauseDescriptionRecovery: vi.fn(),
      onResumeDescriptionRecovery: vi.fn(),
      onDiscardDescriptionRecovery: vi.fn()
    });
    const unconfirmed: SelectedJobDescriptionUpdateView = {
      kind: "unconfirmed",
      description: "Changed",
      message: "Unknown outcome."
    };
    const { rerender } = render(<SelectedJobDetailsPanel
      model={model(selected({ descriptionUpdate: unconfirmed }))}
      actions={bound}
    />);
    await user.click(screen.getByRole("button", {
      name: "Pause description recovery"
    }));
    expect(bound.onPauseDescriptionRecovery).toHaveBeenCalledOnce();

    fireEvent.change(screen.getByLabelText("Job description"), {
      target: { value: "Changed" }
    });
    expect((screen.getByRole("button", { name: "Save description" }) as HTMLButtonElement).disabled)
      .toBe(true);
    expect((screen.getByRole("textbox", { name: "Job description" }) as HTMLTextAreaElement).value).toBe("Changed");
    expect(screen.getByText("Read the current description before saving again.")).toBeTruthy();

    rerender(<SelectedJobDetailsPanel model={model(selected({
      descriptionUpdate: {
        kind: "not-tracked",
        description: "Changed",
        message: "Paused."
      }
    }))} actions={bound} />);
    await user.click(screen.getByRole("button", {
      name: "Resume description recovery"
    }));
    await user.click(screen.getByRole("button", {
      name: "Discard description recovery"
    }));
    expect(bound.onResumeDescriptionRecovery).toHaveBeenCalledOnce();
    expect(bound.onDiscardDescriptionRecovery).toHaveBeenCalledOnce();

    const unrelated: JobDescriptionRecoveryView = {
      kind: "not-tracked",
      message: "Other recovery.",
      jobRef: OTHER_JOB,
      projectRef: PROJECT,
      actorRef: ACTOR,
      apiOrigin: "https://api.example.test",
    };
    rerender(<SelectedJobDetailsPanel
      model={model(selected(), unrelated)}
      actions={bound}
    />);
    expect((screen.getByRole("button", {
      name: "Resume description recovery"
    }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByText("Other recovery.")).toBeNull();
    expect(screen.getByText("Resume recovery to read the current description before saving again.")).toBeTruthy();
  });

  it("retains the uncertain draft through a differing refresh and requires a deliberate save", () => {
    const bound = actions({ onSaveDescription: vi.fn() });
    const { rerender } = render(<SelectedJobDetailsPanel model={model(selected({
      descriptionUpdate: { kind: "unconfirmed", description: "My draft", message: "Unknown outcome." }
    }))} actions={bound} />);
    const input = screen.getByLabelText("Job description") as HTMLTextAreaElement;
    fireEvent.change(input, { target: { value: "My draft" } });
    fireEvent.click(screen.getByRole("button", { name: "Save description" }));
    expect(bound.onSaveDescription).not.toHaveBeenCalled();
    rerender(<SelectedJobDetailsPanel model={model(selected({ currentDescription: "Other editor's value",
      descriptionUpdate: { kind: "observed", attemptedDescription: "Requested", message: "Current value read; earlier outcome unknown." }
    }))} actions={bound} />);
    expect(input.value).toBe("My draft");
    expect(screen.getByText(/Current saved description: Other editor/)).toBeTruthy();
    expect(bound.onSaveDescription).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Save description" }));
    expect(bound.onSaveDescription).toHaveBeenCalledExactlyOnceWith("My draft");
  });

  it("preserves a divergent draft across remote changes and resets it", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<SelectedJobDetailsPanel
      model={model()}
      actions={actions()}
    />);
    const description = screen.getByLabelText("Job description");

    rerender(<SelectedJobDetailsPanel
      model={model(selected({ currentDescription: "Remote one" }))}
      actions={actions()}
    />);
    expect((description as HTMLTextAreaElement).value).toBe("Remote one");

    await user.clear(description);
    await user.type(description, "Local draft");
    rerender(<SelectedJobDetailsPanel
      model={model(selected({ currentDescription: "Remote two" }))}
      actions={actions()}
    />);
    expect((description as HTMLTextAreaElement).value).toBe("Local draft");
    expect(screen.getByText(/Current saved description: Remote two/)).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Reset to saved description" }));
    expect((description as HTMLTextAreaElement).value).toBe("Remote two");
    expect(screen.queryByText(/Current saved description:/)).toBeNull();
  });

  it("resets the editor for the same Job ref under another resource", () => {
    const { rerender } = render(<SelectedJobDetailsPanel
      model={model()}
      actions={actions()}
    />);
    fireEvent.change(screen.getByLabelText("Job description"), {
      target: { value: "Local draft" }
    });

    const next = selected({
      resourceKey: "resource:other-scope" as
        SelectedJobDetailsView["resourceKey"],
      currentDescription: "Other resource description"
    });
    rerender(<SelectedJobDetailsPanel model={model(next)} actions={actions()} />);
    expect((screen.getByLabelText(
      "Job description"
    ) as HTMLTextAreaElement).value).toBe("Other resource description");
    expect(screen.queryByText(/Current saved description:/)).toBeNull();
  });
});

it("restores attempted text locally without replaying a recovered save", () => {
  const bound = actions();
  render(<SelectedJobDetailsPanel model={model(selected({ currentDescription: "Read back",
    descriptionUpdate: { kind: "observed", attemptedDescription: "Attempted", message: "Current value read." }
  }))} actions={bound} />);
  const input = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Job description" });
  expect(input.value).toBe("Read back");
  fireEvent.click(screen.getByRole("button", { name: "Restore attempted text to editor" }));
  expect(input.value).toBe("Attempted");
  expect(bound.onSaveDescription).not.toHaveBeenCalled();
});
