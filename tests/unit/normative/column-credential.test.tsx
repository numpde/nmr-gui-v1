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
    const commands = {
      changeDraft: vi.fn(),
      pasteCredentialText: vi.fn(),
      selectFile: vi.fn(),
      importDraft: vi.fn(),
      cancelImport: vi.fn(),
      useRememberedCredential: vi.fn(),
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
      persistence: { status: persistenceStatus },
      credentialChangeLocked: false,
      credentialLockedBySignedMutation: false,
      authenticationVerification: { status: "idle" }
    }) as unknown as WorkspaceIdentitySnapshot;
    const view = render(
      <ColumnCredential
        ref={ref}
        addButtonRef={addButtonRef}
        identity={identity("importing", "saving")}
        commands={commands}
      />
    );
    const fileInput = screen.getByLabelText("Credential file") as HTMLInputElement;
    const pasteInput = screen.getByLabelText("Credential JSON");
    const rememberedUser = screen.getByText("principal:user:remembered")
      .closest("button");
    if (rememberedUser === null) throw new Error("Missing remembered user selection.");
    expect(rememberedUser.disabled).toBe(true);
    fireEvent.click(rememberedUser);
    expect(commands.useRememberedCredential).not.toHaveBeenCalled();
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
        addButtonRef={addButtonRef}
        identity={identity("editing", "saving")}
        commands={commands}
      />
    );
    expect(document.activeElement).not.toBe(pasteInput);

    view.rerender(
      <ColumnCredential
        ref={ref}
        addButtonRef={addButtonRef}
        identity={identity("editing", "session-only")}
        commands={commands}
      />
    );
    expect(document.activeElement).toBe(pasteInput);
  });

  it("keeps selection and Forget within each user card", () => {
    const forget = vi.fn();
    const removeRememberedCredential = vi.fn();
    render(
      <ColumnCredential
        ref={createRef<CredentialImportViewHandle>()}
        addButtonRef={createRef<HTMLButtonElement>()}
        identity={{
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
          persistence: { status: "session-only" },
          credentialChangeLocked: false,
          credentialLockedBySignedMutation: false,
          authenticationVerification: { status: "idle" }
        } as unknown as WorkspaceIdentitySnapshot}
        commands={{
          forget,
          removeRememberedCredential
        } as unknown as WorkspaceIdentityCommands}
      />
    );

    const activeCard = screen.getByText("principal:user:active")
      .closest("article");
    const rememberedCard = screen.getByText("principal:user:remembered")
      .closest("article");
    if (activeCard === null || rememberedCard === null) {
      throw new Error("User selection is not contained by its user card.");
    }
    const forgetActive = within(activeCard).getByRole("button", {
      name: "Forget principal:user:active"
    });
    const forgetRemembered = within(rememberedCard).getByRole("button", {
      name: "Forget principal:user:remembered"
    });
    expect(forgetActive.textContent).toBe("×");
    expect(forgetRemembered.textContent).toBe("×");
    fireEvent.click(forgetActive);
    expect(forget).not.toHaveBeenCalled();
    expect(screen.getByRole("button", {
      name: "Confirm forget principal:user:active"
    })).toBe(forgetActive);
    expect(forgetActive.textContent).toBe("×");
    fireEvent.click(forgetActive);
    expect(forget).toHaveBeenCalledOnce();

    fireEvent.click(forgetRemembered);
    expect(removeRememberedCredential).not.toHaveBeenCalled();
    fireEvent.click(forgetRemembered);
    expect(removeRememberedCredential).toHaveBeenCalledWith(
      "credential:user:remembered",
      "sha256:remembered"
    );
  });
});
