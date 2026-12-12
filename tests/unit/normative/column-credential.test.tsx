// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within
} from "@testing-library/react";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ReferenceNotificationContext } from "../../../src/ui/use-notification-queue";
import { ColumnCredential } from "../../../src/features/workspace/ColumnCredential";
import type { CredentialImportViewHandle } from "../../../src/features/workspace/credential-import-view";
import type {
  WorkspaceIdentityCommands,
  WorkspaceIdentitySnapshot
} from "../../../src/features/workspace/workspace-view";

afterEach(cleanup);

describe("ColumnCredential", () => {
  it("resets its file input and waits for import and persistence before focusing", () => {
    const ref = createRef<CredentialImportViewHandle>();
    const addButtonRef = createRef<HTMLButtonElement>();
    const onProjectsRevealRequested = vi.fn();
    const commands = {
      changeDraft: vi.fn(),
      pasteCredentialText: vi.fn(),
      selectFile: vi.fn(),
      importDraft: vi.fn(),
      cancelImport: vi.fn(),
      loadProjectsForCredential: vi.fn(() => true),
      removeRememberedCredential: vi.fn()
    } as unknown as WorkspaceIdentityCommands;
    const identity = (
      importStatus: "importing" | "editing",
      persistenceStatus: "saving" | "session-only"
    ) => ({
      credential: null,
      rememberedCredentials: [{
        principalRef: "principal:user:remembered",
        credentialId: "credential:user:remembered",
        publicKeyFingerprint: "sha256:remembered",
        ignoredDocumentKeys: []
      }],
      importWorkflow: { status: importStatus, draft: "{}" },
      persistence: persistenceStatus === "saving"
        ? {
            status: "saving",
            target: {
              apiOrigin: "https://api.example.test",
              credentialId: "credential:user:remembered",
              publicKeyFingerprint: "sha256:remembered"
            },
            retryingRemember: false,
            browserValueWasRemembered: false,
            currentWasRemembered: false
          }
        : { status: "session-only" },
      credentialChangeLocked: persistenceStatus === "saving",
      credentialLockedBySignedMutation: false,
    }) as unknown as WorkspaceIdentitySnapshot;
    const view = render(
      <ColumnCredential
        ref={ref}
        projectLoadUnavailable={false}
        addButtonRef={addButtonRef}
        identityColorKey={0}
        identity={identity("importing", "saving")}
        commands={commands}
        onProjectsRevealRequested={onProjectsRevealRequested}
      />
    );
    const fileInput = screen.getByLabelText("Credential file") as HTMLInputElement;
    const fileAction = screen.getByRole("button", { name: "Import credential file" });
    const openFileChooser = vi.spyOn(fileInput, "click");
    fireEvent.click(fileAction);
    expect(openFileChooser).not.toHaveBeenCalled();
    const pasteInput = screen.getByLabelText("Use a credential");
    const rememberedUser = screen.getByRole("button", {
      name: "Show projects for principal:user:remembered"
    }) as HTMLButtonElement;
    expect(rememberedUser.disabled).toBe(true);
    fireEvent.click(rememberedUser);
    expect(commands.loadProjectsForCredential).not.toHaveBeenCalled();
    expect(onProjectsRevealRequested).not.toHaveBeenCalled();
    Object.defineProperty(fileInput, "value", {
      configurable: true,
      value: "credential.json",
      writable: true
    });

    act(() => {
      ref.current?.resetFileInput();
      ref.current?.requestFocus("paste");
    });
    expect(fileInput.value).toBe("");
    expect(document.activeElement).not.toBe(pasteInput);

    view.rerender(
      <ColumnCredential
        ref={ref}
        projectLoadUnavailable={false}
        addButtonRef={addButtonRef}
        identityColorKey={0}
        identity={identity("editing", "saving")}
        commands={commands}
        onProjectsRevealRequested={onProjectsRevealRequested}
      />
    );
    expect(document.activeElement).not.toBe(pasteInput);

    view.rerender(
      <ColumnCredential
        ref={ref}
        projectLoadUnavailable={false}
        addButtonRef={addButtonRef}
        identityColorKey={0}
        identity={identity("editing", "session-only")}
        commands={commands}
        onProjectsRevealRequested={onProjectsRevealRequested}
      />
    );
    expect(document.activeElement).toBe(pasteInput);
    fireEvent.click(fileAction);
    expect(openFileChooser).toHaveBeenCalledOnce();
    const file = new File(["{}"], "credential.json", { type: "application/json" });
    fireEvent.change(fileInput, { target: { files: [file] } });
    expect(commands.selectFile).toHaveBeenCalledWith(file);
    rememberedUser.focus();
    fireEvent.click(rememberedUser);
    expect(commands.loadProjectsForCredential).toHaveBeenCalledOnce();
    expect(onProjectsRevealRequested).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(pasteInput);
  });

  it("routes project reveal, selection, and Forget within each user card", async () => {
    const forget = vi.fn();
    const loadProjectsForCredential = vi.fn(() => true);
    const removeRememberedCredential = vi.fn();
    const remember = vi.fn();
    const onProjectsRevealRequested = vi.fn();
    const ref = createRef<CredentialImportViewHandle>();
    const addButtonRef = createRef<HTMLButtonElement>();
    const identity = {
      credential: {
        principalRef: "principal:user:active",
        credentialId: "credential:user:active",
        publicKeyFingerprint: "sha256:active",
        ignoredDocumentKeys: []
      },
      rememberedCredentials: [{
        principalRef: "principal:user:remembered",
        credentialId: "credential:user:remembered",
        publicKeyFingerprint: "sha256:remembered",
        ignoredDocumentKeys: []
      }],
      importWorkflow: { status: "closed" },
      persistence: {
        status: "another-credential-remembered",
        conflict: "Browser retention changed.",
        retry: "remember"
      },
      credentialChangeLocked: false,
      credentialLockedBySignedMutation: false,
    } as unknown as WorkspaceIdentitySnapshot;
    const commands = {
      forget,
      loadProjectsForCredential,
      remember,
      removeRememberedCredential
    } as unknown as WorkspaceIdentityCommands;
    const showReference = vi.fn();
    const view = render(
      <ColumnCredential
        ref={ref}
        projectLoadUnavailable={false}
        addButtonRef={addButtonRef}
        identityColorKey={0}
        identity={identity}
        commands={commands}
        onProjectsRevealRequested={onProjectsRevealRequested}
      />, { wrapper: ({ children }) => <ReferenceNotificationContext.Provider value={showReference}>{children}</ReferenceNotificationContext.Provider> }
    );

    const activeSelection = screen.getByRole("button", {
      name: "Show projects for principal:user:active"
    }) as HTMLButtonElement;
    const rememberedSelection = screen.getByRole("button", {
      name: "Show projects for principal:user:remembered"
    }) as HTMLButtonElement;
    fireEvent.click(rememberedSelection);
    expect(loadProjectsForCredential).toHaveBeenCalledOnce();
    expect(onProjectsRevealRequested).toHaveBeenCalledOnce();
    loadProjectsForCredential.mockClear();
    onProjectsRevealRequested.mockClear();
    loadProjectsForCredential.mockReturnValueOnce(false);
    fireEvent.click(rememberedSelection);
    expect(loadProjectsForCredential).toHaveBeenCalledOnce();
    expect(onProjectsRevealRequested).not.toHaveBeenCalled();
    loadProjectsForCredential.mockClear();
    fireEvent.click(activeSelection);
    expect(loadProjectsForCredential).toHaveBeenCalledWith(
      "credential:user:active",
      "sha256:active"
    );
    expect(onProjectsRevealRequested).toHaveBeenCalledOnce();
    loadProjectsForCredential.mockClear();
    onProjectsRevealRequested.mockClear();
    const activeCard = activeSelection?.closest("article") ?? null;
    const rememberedCard = rememberedSelection?.closest("article") ?? null;
    if (activeCard === null || rememberedCard === null) {
      throw new Error("User selection is not contained by its user card.");
    }
    expect(within(activeCard).getByRole("button", {
      name: "Copy principal reference"
    })).toBeTruthy();
    expect(activeCard.getAttribute("data-card-reference")).toBe("credential:user:active");
    fireEvent.click(within(activeCard).getByRole("button", { name: "Show Credential ID" }));
    expect(showReference).toHaveBeenCalledExactlyOnceWith({ value: "credential:user:active", label: "Credential ID" });
    expect(loadProjectsForCredential).not.toHaveBeenCalled();
    const forgetActive = within(activeCard).getByRole("button", {
      name: "Forget principal:user:active"
    });
    const retrySaving = within(activeCard).getByRole("button", {
      name: "Retry saving principal:user:active"
    });
    const forgetRemembered = within(rememberedCard).getByRole("button", {
      name: "Forget principal:user:remembered"
    });
    const rememberedActions = forgetRemembered.parentElement;
    expect(rememberedActions).not.toBeNull();
    fireEvent.click(rememberedActions!);
    expect(loadProjectsForCredential).not.toHaveBeenCalled();
    expect(forgetActive.querySelector("svg")).not.toBeNull();
    expect(forgetRemembered.querySelector("svg")).not.toBeNull();
    expect(retrySaving.querySelector("svg")).not.toBeNull();
    expect(forgetActive.title).toBe("Forget principal:user:active");
    expect(retrySaving.title).toBe("Retry saving principal:user:active");
    expect(screen.queryByRole("alert")).toBeNull();
    view.rerender(
      <ColumnCredential
        ref={ref}
        projectLoadUnavailable={false}
        addButtonRef={addButtonRef}
        identityColorKey={0}
        identity={{
          ...identity,
          persistence: {
            status: "saving",
            target: {
              apiOrigin: "https://api.example.test",
              credentialId: "credential:user:active",
              publicKeyFingerprint: "sha256:active"
            },
            retryingRemember: true,
            browserValueWasRemembered: false,
            currentWasRemembered: false
          }
        } as unknown as WorkspaceIdentitySnapshot}
        commands={commands}
        onProjectsRevealRequested={onProjectsRevealRequested}
      />
    );
    const busyRetry = screen.getByRole<HTMLButtonElement>("button", {
      name: "Retry saving principal:user:active"
    });
    expect(busyRetry.disabled).toBe(true);
    expect(busyRetry.getAttribute("aria-busy")).toBe("true");
    expect(screen.queryByRole("status")).toBeNull();
    view.rerender(
      <ColumnCredential
        ref={ref}
        projectLoadUnavailable={false}
        addButtonRef={addButtonRef}
        identityColorKey={0}
        identity={identity}
        commands={commands}
        onProjectsRevealRequested={onProjectsRevealRequested}
      />
    );
    fireEvent.click(forgetActive);
    expect(screen.getByRole("button", {
      name: "Confirm forget principal:user:active"
    })).toBe(forgetActive);
    expect(forgetActive.title).toBe("Confirm forget principal:user:active");
    expect(forgetActive.querySelector("svg")).not.toBeNull();
    fireEvent.click(forgetActive);
    expect(forget).toHaveBeenCalledOnce();

    fireEvent.click(forgetRemembered);
    fireEvent.click(forgetRemembered);
    expect(removeRememberedCredential).toHaveBeenCalledWith(
      "credential:user:remembered",
      "sha256:remembered"
    );
    expect(loadProjectsForCredential).not.toHaveBeenCalled();

    view.rerender(
      <ColumnCredential
        ref={ref}
        projectLoadUnavailable={false}
        addButtonRef={addButtonRef}
        identityColorKey={0}
        identity={{
          ...identity,
          importWorkflow: { status: "editing", draft: "{}" }
        }}
        commands={commands}
        onProjectsRevealRequested={onProjectsRevealRequested}
      />
    );
    expect(screen.getByRole<HTMLButtonElement>("button", {
      name: "Retry saving principal:user:active"
    }).disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>("button", {
      name: "Forget principal:user:active"
    }).disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>("button", {
      name: "Forget principal:user:remembered"
    }).disabled).toBe(false);
  });
});
