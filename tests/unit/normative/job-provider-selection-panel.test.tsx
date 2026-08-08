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

    const heading = screen.getByRole("heading", { name: "Selected providers" });
    expect(heading.parentElement?.contains(screen.getByText("Provider (provider:one)"))).toBe(true);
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
