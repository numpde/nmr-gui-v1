// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { JobProviderSelectionPanel, type JobProviderSelectionPanelActions } from "../../../src/features/workspace/JobProviderSelectionPanel";
import type { JobProviderSelectionPanelModel } from "../../../src/features/workspace/job-provider-selection-panel-model";
import { providerRef } from "../helpers/public-api-refs";

function actions(overrides: Partial<JobProviderSelectionPanelActions> = {}): JobProviderSelectionPanelActions {
  return { onRead: vi.fn(), onBeginEdit: vi.fn(), onToggleProvider: vi.fn(), onClearDraft: vi.fn(), onPreview: vi.fn(), onCancelEdit: vi.fn(), onConfirm: vi.fn(), ...overrides };
}
afterEach(cleanup);

describe("JobProviderSelectionPanel", () => {
  it("groups the selected provider list in its own panel element", () => {
    render(<JobProviderSelectionPanel model={{
      kind: "visible",
      context: { kind: "job", jobRef: "job:first" },
      readAction: { label: "Refresh provider selection", state: "ready" },
      currentSelection: [{ providerRef: providerRef("provider:one"), label: "Provider (provider:one)" }],
      failureMessage: null,
      editor: { kind: "hidden" },
      uncertainty: null
    }} actions={actions()} />);

    expect(screen.getByRole("region", { name: "Current provider selection" }).contains(screen.getByText("Provider (provider:one)"))).toBe(true);
    expect(screen.queryByText("No providers selected.")).toBeNull();
    expect(document.querySelector(".job-description-editor")).toBeNull();
  });

  it("renders a loaded empty selection instead of leaving the current region blank", () => {
    render(<JobProviderSelectionPanel model={{
      kind: "visible",
      context: { kind: "job", jobRef: "job:first" },
      readAction: { label: "Refresh provider selection", state: "ready" },
      currentSelection: [],
      failureMessage: null,
      editor: { kind: "hidden" },
      uncertainty: null
    }} actions={actions()} />);

    expect(screen.getByRole("region", { name: "Current provider selection" }).textContent).toContain("No providers selected.");
  });

  it("keeps the current selection stable while editing", () => {
    const ref = providerRef("provider:one");
    render(<JobProviderSelectionPanel model={{
      kind: "visible",
      context: { kind: "job", jobRef: "job:first" },
      readAction: { label: "Refresh provider selection", state: "ready" },
      currentSelection: [{ providerRef: ref, label: "Provider (provider:one)" }],
      failureMessage: null,
      editor: {
        kind: "draft",
        candidates: [{ providerRef: ref, label: "Provider (provider:one)", selected: true, advertised: true, unadvertisedSelectionSuffix: "" }],
        clearDisabled: false,
        reviewDisabled: false
      },
      uncertainty: null
    }} actions={actions()} />);

    expect(screen.getAllByText("Provider (provider:one)")).toHaveLength(2);
    expect(screen.getByRole("region", { name: "Current provider selection" }).textContent).toContain("Provider (provider:one)");
    expect(screen.getByRole("region", { name: "Edit provider selection" }).textContent).toContain("Intended provider selection");
    expect(document.querySelectorAll(".job-description-editor")).toHaveLength(0);
  });

  it("uses the same provider rows for the intended review value", () => {
    const currentRef = providerRef("provider:dev");
    render(<JobProviderSelectionPanel model={{
      kind: "visible",
      context: { kind: "job", jobRef: "job:first" },
      readAction: { label: "Refresh provider selection", state: "ready" },
      currentSelection: [{ providerRef: currentRef, label: "Magnet provider" }],
      failureMessage: null,
      editor: {
        kind: "preview",
        confirmation: "clear-all",
        intendedProviders: []
      },
      uncertainty: null
    }} actions={actions()} />);

    const review = screen.getByRole("region", { name: "Provider selection confirmation" });
    expect(review.querySelectorAll(".provider-directory-list")).toHaveLength(0);
    expect(screen.getByRole("heading", { name: "Intended selection" })).toBeTruthy();
    expect(review.textContent).toContain("No providers selected.");
    expect(review.textContent).not.toContain("Empty provider set");
  });

  it("decodes provider checkbox events into branded refs", async () => {
    const onToggleProvider = vi.fn();
    const ref = providerRef("provider:one");
    const panel: JobProviderSelectionPanelModel = {
      kind: "visible",
      context: { kind: "job", jobRef: "job:first" },
      readAction: { label: "Refresh provider selection", state: "ready" },
      currentSelection: [],
      failureMessage: null,
      editor: { kind: "draft", candidates: [{ providerRef: ref, label: "Provider (provider:one)", selected: false, advertised: true, unadvertisedSelectionSuffix: "" }], clearDisabled: true, reviewDisabled: false },
      uncertainty: null
    };
    render(<JobProviderSelectionPanel model={panel} actions={actions({ onToggleProvider })} />);
    await userEvent.click(screen.getByRole("checkbox"));
    expect(onToggleProvider).toHaveBeenCalledWith(ref, true);
  });

  it("keeps the Edit action disabled during a read", async () => {
    const onBeginEdit = vi.fn();
    render(<JobProviderSelectionPanel model={{
      kind: "visible",
      context: { kind: "job", jobRef: "job:first" },
      readAction: { label: "Loading provider selection.", state: "busy" },
      currentSelection: null,
      failureMessage: null,
      editor: { kind: "edit", disabled: true },
      uncertainty: null
    }} actions={actions({ onBeginEdit })} />);
    expect((screen.getByRole("button", { name: "Edit provider selection" }) as HTMLButtonElement).disabled).toBe(true);
    expect(onBeginEdit).not.toHaveBeenCalled();
  });

  it("keeps a busy read refresh clickable for supersession", async () => {
    const onRead = vi.fn();
    render(<JobProviderSelectionPanel model={{
      kind: "visible",
      context: { kind: "job", jobRef: "job:first" },
      readAction: { label: "Loading provider selection.", state: "busy" },
      currentSelection: [],
      failureMessage: null,
      editor: { kind: "edit", disabled: true },
      uncertainty: null
    }} actions={actions({ onRead })} />);
    const button = screen.getByRole("button", { name: "Loading provider selection." });
    expect((button as HTMLButtonElement).disabled).toBe(false);
    await userEvent.click(button);
    expect(onRead).toHaveBeenCalledOnce();
  });
});
