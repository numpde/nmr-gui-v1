// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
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
      useRememberedCredential: vi.fn()
    } as unknown as WorkspaceIdentityCommands;
    const identity = (
      importStatus: "importing" | "editing",
      persistenceStatus: "saving" | "session-only"
    ) => ({
      credential: null,
      rememberedCredentials: [],
      importWorkflow: { status: importStatus, draft: "{}" },
      persistence: { status: persistenceStatus },
      credentialChangeLocked: false,
      credentialLockedBySignedMutation: false,
      authenticationVerification: { status: "idle" }
    }) as WorkspaceIdentitySnapshot;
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
});
