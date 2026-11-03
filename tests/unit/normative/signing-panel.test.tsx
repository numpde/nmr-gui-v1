// @vitest-environment jsdom
import { createRef } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  SigningPanel,
  type SigningPanelActions
} from "../../../src/features/workspace/SigningPanel";
import type {
  CredentialImportViewHandle
} from "../../../src/features/workspace/credential-import-view";
import type { SigningPanelModel } from "../../../src/features/workspace/signing-panel-model";
import { principalRef } from "../helpers/public-api-refs";
import { CLIENT_SIGNING_CREDENTIAL_ID } from "../helpers/client-signing-credential";
import { isEd25519PublicKeyFingerprint } from "../../../src/auth/ed25519-key";
import type { AdmittedSigningCredential } from "../../../src/features/workspace/credential-session-controller";
import { signingCredentialFacts } from "../../../src/features/workspace/signing-credential-facts";

const fingerprint = "A".repeat(43);
if (!isEd25519PublicKeyFingerprint(fingerprint)) {
  throw new Error("Invalid test Ed25519 public-key fingerprint fixture.");
}
const signingKeyUsages: KeyUsage[] = ["sign"];
const signingKey: CryptoKey & Readonly<{ privateMaterial: string }> =
  Object.freeze({
    algorithm: Object.freeze({ name: "Ed25519" }),
    extractable: false,
    type: "private",
    usages: signingKeyUsages,
    privateMaterial: "must-not-render"
  });
const sourceCredential: AdmittedSigningCredential = Object.freeze({
  credentialId: CLIENT_SIGNING_CREDENTIAL_ID,
  ignoredDocumentKeys: Object.freeze(["profile"]),
  principalRef: principalRef("principal:user:test-user"),
  signingKey,
  publicKeyFingerprint: fingerprint
});
const credential = signingCredentialFacts(sourceCredential)!;

function panelModel(
  changes: Partial<SigningPanelModel> = {}
): SigningPanelModel {
  return {
    credential,
    rememberedCredentials: [],
    importOpen: false,
    importing: false,
    credentialJsonDraft: "",
    importError: null,
    importDraftSubmittable: false,
    credentialStatus: undefined,
    persistenceLabel: "Credential ready for this session only.",
    persistenceError: null,
    persistenceConflict: null,
    persistenceBusy: false,
    primaryRetentionAction: "remember",
    primaryRetentionBusy: false,
    rememberedCredentialRemovalBusy: false,
    forgetting: false,
    credentialChangeLocked: false,
    credentialLockedBySignedMutation: false,
    ...changes
  };
}

function panelActions(
  changes: Partial<SigningPanelActions> = {}
): SigningPanelActions {
  return {
    onRemember: vi.fn(),
    onRemoveSavedCopy: vi.fn(),
    onUseRememberedCredential: vi.fn(() => false),
    onRemoveRememberedCredential: vi.fn(),
    onBeginReplacement: vi.fn(),
    onForget: vi.fn(),
    onFileSelected: vi.fn(),
    onDraftChanged: vi.fn(),
    onCredentialTextPasted: vi.fn(() => false),
    onImportDraft: vi.fn(),
    onCancelImport: vi.fn(),
    ...changes
  };
}

afterEach(cleanup);

describe("SigningPanel", () => {
  it("returns focus to an unfinished import after selecting a remembered user", () => {
    const useRemembered = vi.fn(() => true);
    const otherFingerprint = `${"B".repeat(42)}A`;
    if (!isEd25519PublicKeyFingerprint(otherFingerprint)) throw new Error("Invalid fingerprint fixture.");
    render(<SigningPanel
      model={panelModel({
        importOpen: true,
        credentialJsonDraft: "unfinished credential",
        rememberedCredentials: [{ ...credential, principalRef: principalRef("principal:user:other"), publicKeyFingerprint: otherFingerprint }]
      })}
      actions={panelActions({ onUseRememberedCredential: useRemembered })}
    />);
    fireEvent.click(screen.getByRole("button", { name: "Use" }));
    expect(useRemembered).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(screen.getByLabelText("Use a credential"));
  });

  it.each([true, false])("preserves page focus on mount with importOpen=%s", (importOpen) => {
    const initialFocus = document.activeElement;
    render(<SigningPanel
      model={panelModel({ importOpen, ...(importOpen ? { credential: null } : {}) })}
      actions={panelActions()}
    />);
    expect(document.activeElement).toBe(initialFocus);
  });

  it("checks the resulting text when paste replaces a selection", () => {
    const pasted = vi.fn(() => true);
    render(<SigningPanel
      model={panelModel({ importOpen: true, credentialJsonDraft: "prefix OLD suffix" })}
      actions={panelActions({ onCredentialTextPasted: pasted })}
    />);
    const input = screen.getByLabelText("Use a credential") as HTMLTextAreaElement;
    input.setSelectionRange(7, 10);
    fireEvent.paste(input, { clipboardData: { getData: () => "NEW" } });
    expect(pasted).toHaveBeenCalledWith("prefix NEW suffix");
  });

  it("renders admitted credential facts without private key material", () => {
    const { container } = render(
      <SigningPanel model={panelModel()} actions={panelActions()} />
    );
    expect(screen.getByText("principal:user:test-user")).toBeTruthy();
    expect(screen.getByText(CLIENT_SIGNING_CREDENTIAL_ID)).toBeTruthy();
    expect(screen.getByText(fingerprint)).toBeTruthy();
    expect(container.textContent).not.toContain("must-not-render");
  });

  it("keeps import controls visible when a remembered credential was not loaded", () => {
    render(<SigningPanel
      model={panelModel({
        credential: null,
        importOpen: true,
        credentialStatus: "Choose a JSON file or paste a credential.",
        persistenceLabel: undefined
      })}
      actions={panelActions()}
    />);
    expect(screen.getByRole("status").textContent).toBe(
      "Choose a JSON file or paste a credential."
    );
    expect(screen.getByLabelText("Use a credential")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Replace" })).toBeNull();
  });

  it("shows saved credentials only in the import view and routes the selected one", async () => {
    const user = userEvent.setup();
    const onUseRememberedCredential = vi.fn(() => true);
    const onRemoveRememberedCredential = vi.fn();
    const actions = panelActions({
      onUseRememberedCredential,
      onRemoveRememberedCredential
    });
    const { rerender } = render(<SigningPanel
      model={panelModel({ rememberedCredentials: [credential] })}
      actions={actions}
    />);

    expect(screen.queryByLabelText("Saved credential")).toBeNull();
    rerender(<SigningPanel
      model={panelModel({
        credential: null,
        rememberedCredentials: [credential],
        importOpen: true,
        persistenceLabel: undefined
      })}
      actions={actions}
    />);

    expect(screen.getByText(
      `principal:user:test-user — ${CLIENT_SIGNING_CREDENTIAL_ID}`
    )).toBeTruthy();
    expect(screen.queryByRole("combobox")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Use" }));
    expect(onUseRememberedCredential).toHaveBeenCalledWith(
      CLIENT_SIGNING_CREDENTIAL_ID,
      fingerprint
    );
    await user.click(screen.getByRole("button", { name: "Remove saved copy" }));
    expect(onRemoveRememberedCredential).toHaveBeenCalledWith(
      CLIENT_SIGNING_CREDENTIAL_ID,
      fingerprint
    );
  });

  it("translates file and draft events into domain values", () => {
    const onFileSelected = vi.fn();
    const onDraftChanged = vi.fn();
    render(<SigningPanel
      model={panelModel({ importOpen: true })}
      actions={panelActions({ onFileSelected, onDraftChanged })}
    />);
    const file = new File(["{}"], "credential.json", {
      type: "application/json"
    });
    fireEvent.change(screen.getByLabelText("API signing credential JSON"), {
      target: { files: [file] }
    });
    fireEvent.change(screen.getByLabelText("Use a credential"), {
      target: { value: "credential-json" }
    });
    expect(onFileSelected).toHaveBeenCalledWith(file);
    expect(onDraftChanged).toHaveBeenCalledWith("credential-json");
  });

  it("prevents only intentionally handled pastes", () => {
    const handled = vi.fn(() => true);
    const { rerender } = render(<SigningPanel
      model={panelModel({ importOpen: true })}
      actions={panelActions({ onCredentialTextPasted: handled })}
    />);
    const textarea = screen.getByLabelText("Use a credential");
    const accepted = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(accepted, "clipboardData", {
      value: { getData: () => "credential-json" }
    });
    expect(textarea.dispatchEvent(accepted)).toBe(false);
    expect(handled).toHaveBeenCalledWith("credential-json");

    const ignored = vi.fn(() => false);
    rerender(<SigningPanel
      model={panelModel({ importOpen: true })}
      actions={panelActions({ onCredentialTextPasted: ignored })}
    />);
    const unhandled = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(unhandled, "clipboardData", {
      value: { getData: () => "plain text" }
    });
    expect(textarea.dispatchEvent(unhandled)).toBe(true);
    expect(ignored).toHaveBeenCalledWith("plain text");
  });

  it("routes primary and additional retention actions", async () => {
    const user = userEvent.setup();
    const onRemember = vi.fn();
    const onRemoveSavedCopy = vi.fn();
    const { rerender } = render(<SigningPanel
      model={panelModel()}
      actions={panelActions({ onRemember, onRemoveSavedCopy })}
    />);
    await user.click(screen.getByRole("button", {
      name: "Remember in this browser"
    }));
    expect(onRemember).toHaveBeenCalledOnce();

    rerender(<SigningPanel
      model={panelModel({ primaryRetentionAction: "remove-saved-copy" })}
      actions={panelActions({ onRemember, onRemoveSavedCopy })}
    />);
    await user.click(screen.getByRole("button", {
      name: "Remove saved copy"
    }));
    expect(onRemoveSavedCopy).toHaveBeenCalledOnce();
  });

  it("preserves import busy and cancellation controls", () => {
    render(<SigningPanel
      model={panelModel({
        importOpen: true,
        importing: true,
        credentialJsonDraft: "credential-json"
      })}
      actions={panelActions()}
    />);
    expect(screen.getByRole("button", { name: "Import typed JSON" })
      .getAttribute("aria-busy")).toBe("true");
    expect((screen.getByRole("button", {
      name: "Cancel"
    }) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByLabelText(
      "Use a credential"
    ) as HTMLTextAreaElement).disabled).toBe(true);
  });

  it("renders workflow errors and locks credential-changing controls", () => {
    render(<SigningPanel
      model={panelModel({
        credentialChangeLocked: true,
        credentialLockedBySignedMutation: true,
        persistenceError: "Browser storage failed.",
        persistenceConflict: "Another tab changed browser storage."
      })}
      actions={panelActions()}
    />);
    expect((screen.getByRole("button", {
      name: "Remember in this browser"
    }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", {
      name: "Replace"
    }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Browser storage failed.")).toBeTruthy();
    expect(screen.getByText(
      "Another tab changed browser storage."
    )).toBeTruthy();
    expect(screen.getByText(/Finish or resolve the current Job change/))
      .toBeTruthy();
  });

  it("clears the native file input through its imperative handle", () => {
    const ref = createRef<CredentialImportViewHandle>();
    render(<SigningPanel
      ref={ref}
      model={panelModel({ importOpen: true })}
      actions={panelActions()}
    />);
    const input = screen.getByLabelText(
      "API signing credential JSON"
    ) as HTMLInputElement;
    Object.defineProperty(input, "value", {
      configurable: true,
      writable: true,
      value: "credential.json"
    });
    ref.current?.resetFileInput();
    expect(input.value).toBe("");
  });

  it("defers paste focus while busy and applies it when editing is ready", () => {
    const ref = createRef<CredentialImportViewHandle>();
    const { rerender } = render(<SigningPanel
      ref={ref}
      model={panelModel({ importOpen: true, importing: true })}
      actions={panelActions()}
    />);
    ref.current?.requestFocus("paste");
    expect(document.activeElement).not.toBe(screen.getByLabelText("Use a credential"));
    rerender(<SigningPanel
      ref={ref}
      model={panelModel({ importOpen: true, importing: false })}
      actions={panelActions()}
    />);
    expect(document.activeElement).toBe(screen.getByLabelText("Use a credential"));
  });

  it("focuses Replace when the closed view becomes available", () => {
    const ref = createRef<CredentialImportViewHandle>();
    const { rerender } = render(<SigningPanel
      ref={ref}
      model={panelModel({ importOpen: true })}
      actions={panelActions()}
    />);
    ref.current?.requestFocus("replace");
    rerender(<SigningPanel
      ref={ref}
      model={panelModel({ importOpen: false })}
      actions={panelActions()}
    />);
    expect(document.activeElement).toBe(screen.getByRole("button", {
      name: "Replace"
    }));
  });

  it("unmounts harmlessly with pending focus", () => {
    const ref = createRef<CredentialImportViewHandle>();
    const rendered = render(<SigningPanel
      ref={ref}
      model={panelModel({ importOpen: true, persistenceBusy: true })}
      actions={panelActions()}
    />);
    ref.current?.requestFocus("replace");
    expect(() => rendered.unmount()).not.toThrow();
  });
});
