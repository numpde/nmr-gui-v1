// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { expectVerificationSuccess } from "../helpers/verification";

import type {
  AuthenticationVerificationResult
} from "../../../src/api/authentication-verification";
import type {
  ImportedSigningCredential
} from "../../../src/auth/client-signing-credential";
import {
  importClientSigningJson
} from "../../../src/auth/client-signing-credential";
import type {
  RememberedSigningCredential,
  RememberedSigningCredentialIdentity,
  RememberedSigningCredentialStore
} from "../../../src/auth/remembered-signing-credential";
import {
  CLIENT_SIGNING_CREDENTIAL_ID as CREDENTIAL_ID,
  CLIENT_SIGNING_JSON as CREDENTIAL_JSON,
  CLIENT_SIGNING_PRIVATE_KEY_PEM as PRIVATE_KEY_PEM,
  credentialRef
} from "../helpers/client-signing-credential";
import {
  testWorkspacePorts,
  Workspace
} from "../helpers/workspace-ports";
import { ColumnWorkspaceApplication } from "../../../src/column-bootstrap";

const RUNTIME_CONFIG = {
  nmrApiOrigin: "https://api.example.test"
};
const OTHER_CREDENTIAL_ID = credentialRef("credential:user:key:v1:51375897995b2e790bddd7dc18a1da4da2d987748d174e0b3408846c6c2e9264");

describe("Workspace credential storage", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  afterEach(cleanup);

  it("offers API information before importing a credential", () => {
    render(<ColumnWorkspaceApplication runtimeConfig={RUNTIME_CONFIG} workspacePorts={testWorkspacePorts()} />);
    fireEvent.click(screen.getByRole("button", { name: "About" }));
    expect(screen.getByRole("link", { name: "About the NMR API (opens in a new tab)" }).getAttribute("href"))
      .toBe("https://api.example.test/api/about/");
  });

  it("keeps imported credential material out of localStorage", async () => {
    const user = userEvent.setup();
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} />);

    await enterReadyCredential(user);

    expectNoCredentialMaterialInLocalStorage();
  });

  it("does not persist credentials after authentication verification", async () => {
    const user = userEvent.setup();
    const runAuthenticationVerification = vi.fn(
      async (): Promise<AuthenticationVerificationResult> => ({
        status: "success",
        httpStatus: 204
      })
    );
    render(
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runAuthenticationVerification }}
      />
    );

    await enterReadyCredential(user);
    await user.click(
      screen.getByRole("button", { name: "Verify API authentication" })
    );
    await expectVerificationSuccess();

    expect(runAuthenticationVerification).toHaveBeenCalledTimes(1);
    expectNoCredentialMaterialInLocalStorage();
  });

  it("remembers a non-extractable signing capability for explicit selection", async () => {
    const user = userEvent.setup();
    const store = memoryCredentialStore();
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      rememberedSigningCredentialStore: store.port
    }} />);

    await enterRememberedCredential(user);
    const remembered = store.current()?.credential;
    expect(remembered?.signingKey.extractable).toBe(false);
    expect(Object.keys(remembered ?? {}).sort()).toEqual([
      "credentialId",
      "ignoredDocumentKeys",
      "principalRef",
      "publicKeyFingerprint",
      "signingKey"
    ]);

    cleanup();
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      rememberedSigningCredentialStore: store.port
    }} />);

    await screen.findByText("Saved credential");
    expect(screen.queryByText("Credential ready and saved in this browser.")).toBeNull();
    expect(screen.getByLabelText("Use a credential")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Use" }));
    await screen.findByText("Credential ready and saved in this browser.");
    expect(screen.queryByLabelText("Use a credential")).toBeNull();
    expect(store.port.read).toHaveBeenCalledWith();
  });

  it("retains a user added in the column workspace across reload", async () => {
    const user = userEvent.setup();
    const store = memoryCredentialStore();
    const releaseRemember = pauseNextReplacement(store);
    const basePorts = testWorkspacePorts();
    const runProjectList = vi.fn(basePorts.runProjectList);
    const workspacePorts = Object.freeze({
      ...basePorts,
      runProjectList,
      rememberedSigningCredentialStore: store.port
    });
    const view = render(
      <ColumnWorkspaceApplication
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={workspacePorts}
      />
    );

    await user.click(screen.getByLabelText("Use a credential"));
    await user.paste(CREDENTIAL_JSON);
    const addedUserCard = await screen.findByRole<HTMLButtonElement>(
      "button",
      { name: "Show projects for principal:user:test-user" }
    );
    const users = screen.getByRole("region", { name: "Users" });
    expect(within(users).queryByRole("status")).toBeNull();
    expect(addedUserCard.disabled).toBe(false);
    releaseRemember();
    await waitFor(() => expect(store.current()).not.toBeNull());

    view.unmount();
    render(
      <ColumnWorkspaceApplication
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={workspacePorts}
      />
    );

    const restoredUserCard = await screen.findByRole<HTMLButtonElement>(
      "button",
      { name: "Show projects for principal:user:test-user" }
    );
    expect(restoredUserCard.getAttribute("aria-pressed")).toBe("false");
    expect(restoredUserCard.closest("article")?.hasAttribute("aria-current")).toBe(false);
    expect(screen.getByLabelText("Use a credential")).toBeTruthy();
    expect(document.activeElement).toBe(document.body);
    expect(runProjectList).not.toHaveBeenCalled();
    const readsBeforeWindowFocus = store.port.read.mock.calls.length;
    fireEvent.focus(window);
    await waitFor(() => expect(store.port.read).toHaveBeenCalledTimes(readsBeforeWindowFocus + 1));
    expect(restoredUserCard.getAttribute("aria-pressed")).toBe("false");
    expect(runProjectList).not.toHaveBeenCalled();
    await user.click(restoredUserCard);
    await waitFor(() => expect(runProjectList).toHaveBeenCalledOnce());
    expect(restoredUserCard.getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByLabelText("Use a credential")).toBeNull();
    expect(await screen.findByText("project:alpha")).toBeTruthy();
  });

  it("keeps an added column user visible when browser retention fails", async () => {
    const user = userEvent.setup();
    const store = memoryCredentialStore();
    store.port.remember.mockRejectedValueOnce(new Error("storage unavailable"));
    const workspacePorts = Object.freeze({
      ...testWorkspacePorts(),
      rememberedSigningCredentialStore: store.port
    });
    render(
      <ColumnWorkspaceApplication
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={workspacePorts}
      />
    );

    await user.click(screen.getByLabelText("Use a credential"));
    await user.paste(CREDENTIAL_JSON);

    expect(await screen.findByText("principal:user:test-user")).toBeTruthy();
    const notifications = await screen.findByRole("region", {
      name: "Notifications"
    });
    expect(within(notifications).getByText(
      /browser retention could not be confirmed/
    )).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Users" }))
      .queryByRole("alert")).toBeNull();
    expect(store.current()).toBeNull();
    await user.click(screen.getByRole("button", {
      name: "Retry saving principal:user:test-user"
    }));
    await waitFor(() => expect(store.current()).not.toBeNull());
  });

  it("asks which credential to use when several are saved for this API", async () => {
    const user = userEvent.setup();
    const imported = await importClientSigningJson(CREDENTIAL_JSON);
    const store = memoryCredentialStore();
    await store.externalReplace(0, [
      { apiOrigin: RUNTIME_CONFIG.nmrApiOrigin, credential: imported },
      {
        apiOrigin: RUNTIME_CONFIG.nmrApiOrigin,
        credential: otherUserCredential(imported)
      }
    ]);

    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      rememberedSigningCredentialStore: store.port
    }} />);

    const chooser = await screen.findByLabelText("Saved credential");
    expect(screen.queryByText("Credential ready and saved in this browser."))
      .toBeNull();
    expect(screen.getAllByRole("option")).toHaveLength(2);
    await user.selectOptions(chooser, screen.getByRole("option", {
      name: `principal:user:other-user — ${OTHER_CREDENTIAL_ID}`
    }));
    await user.click(screen.getByRole("button", { name: "Use" }));
    await screen.findByText("principal:user:other-user");
    await screen.findByText("Credential ready and saved in this browser.");
    expect(button("Remove saved copy")).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(button("Replace")));

    await user.click(screen.getByRole("button", { name: "Replace" }));
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.getByText(
      `principal:user:test-user — ${CREDENTIAL_ID}`
    )).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Use" }));
    await screen.findByText("principal:user:test-user");
    expect(store.all()).toHaveLength(2);
  });

  it("loads projects after activating a remembered column user", async () => {
    const user = userEvent.setup();
    const imported = await importClientSigningJson(CREDENTIAL_JSON);
    const store = memoryCredentialStore();
    await store.externalReplace(0, [
      { apiOrigin: RUNTIME_CONFIG.nmrApiOrigin, credential: imported },
      {
        apiOrigin: RUNTIME_CONFIG.nmrApiOrigin,
        credential: otherUserCredential(imported)
      }
    ]);
    const basePorts = testWorkspacePorts();
    const runProjectList = vi.fn(basePorts.runProjectList);
    const signSigningMaterial = vi.fn(basePorts.signSigningMaterial);
    render(
      <ColumnWorkspaceApplication
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={Object.freeze({
          ...basePorts,
          rememberedSigningCredentialStore: store.port,
          runProjectList,
          signSigningMaterial
        })}
      />
    );

    const rememberedUserCard = await screen.findByRole<HTMLButtonElement>(
      "button", { name: "Show projects for principal:user:other-user" }
    );
    const usersColumn = screen.getByRole("region", { name: "Users" });
    const userOrder = () => within(usersColumn).getAllByRole("button", {
      name: /^Show projects for /
    }).map((button) => button.getAttribute("aria-label"));
    const initialUserOrder = userOrder();
    await user.click(rememberedUserCard);

    await waitFor(() => expect(runProjectList).toHaveBeenCalledOnce());
    expect(signSigningMaterial).toHaveBeenCalledWith(
      expect.objectContaining({ credentialId: OTHER_CREDENTIAL_ID }),
      expect.anything()
    );
    expect(userOrder()).toEqual(initialUserOrder);
    expect(rememberedUserCard.getAttribute("aria-pressed")).toBe("true");
    expect(await screen.findByText("project:alpha")).toBeTruthy();
  });

  // This covers several complete signed user/project transitions through the DOM.
  it("restores a remembered user's Project only after its fresh response", async () => {
    const user = userEvent.setup();
    const imported = await importClientSigningJson(CREDENTIAL_JSON);
    const store = memoryCredentialStore();
    await store.externalReplace(0, [
      { apiOrigin: RUNTIME_CONFIG.nmrApiOrigin, credential: imported },
      {
        apiOrigin: RUNTIME_CONFIG.nmrApiOrigin,
        credential: otherUserCredential(imported)
      }
    ]);
    const basePorts = testWorkspacePorts();
    let releaseReturn!: () => void;
    const returnGate = new Promise<void>((resolve) => {
      releaseReturn = resolve;
    });
    const runProjectList = vi.fn(async (...args: Parameters<
      typeof basePorts.runProjectList
    >) => {
      if (runProjectList.mock.calls.length === 3) await returnGate;
      return basePorts.runProjectList(...args);
    });
    const signSigningMaterial = vi.fn(basePorts.signSigningMaterial);
    render(
      <ColumnWorkspaceApplication
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{
          ...basePorts,
          rememberedSigningCredentialStore: store.port,
          runProjectList,
          signSigningMaterial
        }}
      />
    );

    await user.click(await screen.findByRole("button", {
      name: "Show projects for principal:user:test-user"
    }));
    await user.click(await screen.findByRole("button", {
      name: "Select Project project:next"
    }));
    await user.click(screen.getByRole("button", { name: "Add job" }));
    const firstUserDraft = screen.getByPlaceholderText(
      "Describe this analysis job briefly."
    );
    await user.type(firstUserDraft, "First user's private draft");
    await user.click(screen.getByRole("button", {
      name: "Show projects for principal:user:other-user"
    }));
    await waitFor(() => expect(runProjectList).toHaveBeenCalledTimes(2));
    expect(screen.queryByDisplayValue("First user's private draft")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Add job" }));
    expect((screen.getByPlaceholderText(
      "Describe this analysis job briefly."
    ) as HTMLTextAreaElement).value).toBe("");

    await user.click(screen.getByRole("button", {
      name: "Show projects for principal:user:test-user"
    }));
    await waitFor(() => expect(runProjectList).toHaveBeenCalledTimes(3));
    expect(screen.queryByRole("button", {
      name: "Select Project project:next"
    })).toBeNull();

    releaseReturn();
    const restored = await screen.findByRole("button", {
      name: "Select Project project:next"
    });
    await waitFor(() => expect(restored.getAttribute("aria-pressed")).toBe("true"));
    expect(signSigningMaterial).toHaveBeenLastCalledWith(
      expect.objectContaining({ credentialId: CREDENTIAL_ID }),
      expect.anything()
    );
  }, 15_000);

  it("uses a superseded restore revision for file-import cleanup", async () => {
    const remembered = await importClientSigningJson(CREDENTIAL_JSON);
    const store = memoryCredentialStore();
    await store.externalReplace(0, {
      apiOrigin: RUNTIME_CONFIG.nmrApiOrigin,
      credential: remembered
    });
    let resolveRead!: (snapshot: ReturnType<typeof store.snapshot>) => void;
    store.port.read.mockImplementationOnce(() => new Promise((resolve) => {
      resolveRead = resolve;
    }));
    let pendingReader: PendingFileReader | undefined;
    class PendingFileReader {
      result: string | null = null;
      error: DOMException | null = null;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onabort: (() => void) | null = null;
      readAsText() { pendingReader = this; }
      abort() { this.onabort?.(); }
    }
    vi.stubGlobal("FileReader", PendingFileReader);
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      rememberedSigningCredentialStore: store.port
    }} />);
    await waitFor(() => expect(store.port.read).toHaveBeenCalledOnce());

    fireEvent.change(screen.getByLabelText(
      "API user signing credential JSON"
    ), {
      target: {
        files: [new File([CREDENTIAL_JSON], "credential.json")]
      }
    });
    await act(async () => {
      resolveRead(store.snapshot());
      await Promise.resolve();
    });

    expect(screen.queryByText(CREDENTIAL_ID)).toBeNull();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
    if (pendingReader === undefined) {
      throw new Error("Credential file reader did not start.");
    }
    pendingReader.result = CREDENTIAL_JSON;
    pendingReader.onload?.();
    await screen.findByText("Credential ready for this session only.");
    expect(store.port.replace).toHaveBeenCalledWith(1, null);
    expect(store.current()).toBeNull();
  });

  it("preserves an explicit draft against a delayed browser restore", async () => {
    const remembered = await importClientSigningJson(CREDENTIAL_JSON);
    const store = memoryCredentialStore();
    await store.externalReplace(0, {
      apiOrigin: RUNTIME_CONFIG.nmrApiOrigin,
      credential: remembered
    });
    let resolveRead!: (snapshot: ReturnType<typeof store.snapshot>) => void;
    store.port.read.mockImplementationOnce(() => new Promise((resolve) => {
      resolveRead = resolve;
    }));
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      rememberedSigningCredentialStore: store.port
    }} />);
    await waitFor(() => expect(store.port.read).toHaveBeenCalledOnce());
    const editor = screen.getByLabelText("Use a credential");

    fireEvent.change(editor, { target: { value: "explicit draft" } });
    await act(async () => {
      resolveRead(store.snapshot());
      await Promise.resolve();
    });

    expect((editor as HTMLTextAreaElement).value).toBe("explicit draft");
    expect(screen.queryByText(CREDENTIAL_ID)).toBeNull();
    fireEvent.change(editor, { target: { value: CREDENTIAL_JSON } });
    fireEvent.click(screen.getByRole("button", { name: "Import typed JSON" }));
    await screen.findByText("Credential ready for this session only.");
    expect(store.current()).toBeNull();
  });

  it("keeps the retention action mounted and focused while storage settles", async () => {
    const user = userEvent.setup();
    const store = memoryCredentialStore();
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      rememberedSigningCredentialStore: store.port
    }} />);
    await enterReadyCredential(user);
    const remember = button("Remember in this browser");
    const releaseRemember = pauseNextReplacement(store);

    await user.click(remember);
    expect(button("Remember in this browser")).toBe(remember);
    expect(document.activeElement).toBe(remember);
    releaseRemember();
    const keep = await screen.findByRole("button", {
      name: "Remove saved copy"
    });
    expect(keep).toBe(remember);
    expect(document.activeElement).toBe(keep);

    const releaseKeep = pauseNextReplacement(store);
    await user.click(keep);
    expect(button("Remove saved copy")).toBe(keep);
    expect(document.activeElement).toBe(keep);
    releaseKeep();
    const rememberAgain = await screen.findByRole("button", {
      name: "Remember in this browser"
    });
    expect(rememberAgain).toBe(keep);
    expect(document.activeElement).toBe(rememberAgain);
  });

  it("forgets durable and in-memory credential authority together", async () => {
    const user = userEvent.setup();
    const store = memoryCredentialStore();
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      rememberedSigningCredentialStore: store.port
    }} />);
    await enterRememberedCredential(user);

    await user.click(screen.getByRole("button", { name: "Forget" }));

    await screen.findByLabelText("Use a credential");
    expect(store.port.replace).toHaveBeenCalledWith(expect.any(Number), null);
    expect(store.current()).toBeNull();
  });

  it("reconciles browser-wide retention on focus without replacing the live credential", async () => {
    const user = userEvent.setup();
    const store = memoryCredentialStore();
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      rememberedSigningCredentialStore: store.port
    }} />);
    await enterRememberedCredential(user);

    const durable = store.current();
    if (durable === null) throw new Error("Missing remembered test credential.");
    await store.externalReplace(store.snapshot().revision, null);
    let releaseRead: ((snapshot: ReturnType<typeof store.snapshot>) => void) |
      undefined;
    store.port.read.mockImplementationOnce(() => new Promise((resolve) => {
      releaseRead = resolve;
    }));
    const readCount = store.port.read.mock.calls.length;

    fireEvent.focus(window);
    await waitFor(() => expect(store.port.read).toHaveBeenCalledTimes(
      readCount + 1
    ));
    expect(screen.getByText("Credential ready and saved in this browser."))
      .toBeTruthy();
    expect(button("Remove saved copy")).toBeTruthy();
    releaseRead?.(store.snapshot());
    await screen.findByText("Credential ready for this session only.");
    expect(screen.getAllByText(CREDENTIAL_ID).length).toBeGreaterThan(0);

    await store.externalReplace(store.snapshot().revision, {
      apiOrigin: durable.apiOrigin,
      credential: otherUserCredential(durable.credential)
    });
    fireEvent.focus(window);
    await screen.findByText(
      "Credential ready for this session. A different credential is saved in this browser."
    );
    expect(screen.getAllByText(CREDENTIAL_ID).length).toBeGreaterThan(0);

    await user.click(screen.getByRole("button", { name: "Replace" }));
    await user.click(screen.getByRole("button", { name: "Remove saved copy" }));
    expect(screen.getAllByText(CREDENTIAL_ID).length).toBeGreaterThan(0);
    expect(store.current()).toBeNull();
  });

  it("requires an explicit retry after another tab wins credential retention", async () => {
    const user = userEvent.setup();
    const store = memoryCredentialStore();
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      rememberedSigningCredentialStore: store.port
    }} />);
    await enterRememberedCredential(user);

    await store.externalReplace(store.snapshot().revision, null);
    fireEvent.focus(window);
    await screen.findByText("Credential ready for this session only.");
    const replaceImmediately = store.port.replace.getMockImplementation();
    if (replaceImmediately === undefined) {
      throw new Error("Missing remembered-credential test store implementation.");
    }
    store.port.replace.mockImplementationOnce(async (revision, retained) => {
      await store.externalReplace(revision, null);
      return replaceImmediately(revision, retained);
    });

    await user.click(screen.getByRole("button", {
      name: "Remember in this browser"
    }));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "retention changed in another tab"
    );
    expect(screen.getByText(
      "Credential ready for this session only."
    )).toBeTruthy();
    expect(screen.queryByText(
      "Credential ready for this session. Browser storage status is unknown."
    )).toBeNull();
    expect(screen.getAllByText(CREDENTIAL_ID).length).toBeGreaterThan(0);
    expect(store.current()).toBeNull();

    await user.click(screen.getByRole("button", {
      name: "Remember in this browser"
    }));
    await screen.findByText("Credential ready and saved in this browser.");
    expect(store.current()?.credential.credentialId).toBe(CREDENTIAL_ID);
  });

  it("forgets the live credential without removing another tab's saved credential", async () => {
    const user = userEvent.setup();
    const store = memoryCredentialStore();
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      rememberedSigningCredentialStore: store.port
    }} />);
    await enterRememberedCredential(user);

    const replaceImmediately = store.port.replace.getMockImplementation();
    const durable = store.current();
    if (replaceImmediately === undefined || durable === null) {
      throw new Error("Missing remembered-credential replacement fixture.");
    }
    store.port.replace.mockImplementationOnce(async (revision, requested) => {
      if (requested !== null) {
        throw new Error("Forget test expected an empty replacement.");
      }
      await store.externalReplace(revision, {
        apiOrigin: durable.apiOrigin,
        credential: otherUserCredential(durable.credential)
      });
      return replaceImmediately(revision, requested);
    });

    await user.click(screen.getByRole("button", { name: "Forget" }));
    await screen.findByLabelText("Use a credential");
    expect(store.current()?.credential.credentialId)
      .toBe(OTHER_CREDENTIAL_ID);
    expect(screen.getByText(
      `principal:user:other-user — ${OTHER_CREDENTIAL_ID}`
    )).toBeTruthy();
  });

  it("accepts a Forget already completed by another tab", async () => {
    const user = userEvent.setup();
    const store = memoryCredentialStore();
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      rememberedSigningCredentialStore: store.port
    }} />);
    await enterRememberedCredential(user);

    const replaceImmediately = store.port.replace.getMockImplementation();
    if (replaceImmediately === undefined) {
      throw new Error("Missing remembered-credential replacement fixture.");
    }
    store.port.replace.mockImplementationOnce(async (revision, requested) => {
      if (requested !== null) {
        throw new Error("Forget test expected an empty replacement.");
      }
      await store.externalReplace(revision, null);
      return replaceImmediately(revision, requested);
    });

    await user.click(screen.getByRole("button", { name: "Forget" }));
    await screen.findByLabelText("Use a credential");
    expect(store.current()).toBeNull();
  });

  it("keeps a failed remember explicit while retaining the session credential", async () => {
    const user = userEvent.setup();
    const store = memoryCredentialStore();
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      rememberedSigningCredentialStore: store.port
    }} />);
    await enterReadyCredential(user);
    store.port.replace.mockRejectedValueOnce(new Error("storage denied"));
    await user.click(button("Remember in this browser"));

    expect((await screen.findByRole("alert")).textContent).toContain(
      "browser retention could not be confirmed"
    );
    expect(screen.getByText(
      "Credential ready for this session. Browser storage status is unknown."
    )).toBeTruthy();
    expect(screen.getAllByText(CREDENTIAL_ID).length).toBeGreaterThan(0);
  });

  it("keeps a remembered credential loaded when durable deletion fails", async () => {
    const user = userEvent.setup();
    const store = memoryCredentialStore();
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      rememberedSigningCredentialStore: store.port
    }} />);
    await enterRememberedCredential(user);
    store.port.replace.mockRejectedValueOnce(new Error("storage denied"));

    await user.click(screen.getByRole("button", { name: "Forget" }));

    expect((await screen.findByRole("alert")).textContent).toContain(
      "remains loaded"
    );
    expect(screen.getAllByText(CREDENTIAL_ID).length).toBeGreaterThan(0);
    expect(store.current()).not.toBeNull();
  });

  it("prevents credential replacement while a durable write is unsettled", async () => {
    const user = userEvent.setup();
    const store = memoryCredentialStore();
    const { rerender } = render(
      <Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
        rememberedSigningCredentialStore: store.port
      }} />
    );
    await enterReadyCredential(user);
    const releaseRemember = pauseNextReplacement(store);
    await user.click(button("Remember in this browser"));

    expect(button("Remember in this browser").getAttribute("aria-busy"))
      .toBe("true");
    expect(screen.getByText("Credential ready. Saving in this browser."))
      .toBeTruthy();
    expect(button("Replace").disabled).toBe(true);
    expect(button("Forget").disabled).toBe(true);
    expect(screen.queryByText(/Finish or resolve the current Job change/))
      .toBeNull();
    rerender(<Workspace
      runtimeConfig={{ nmrApiOrigin: "https://other-api.example.test" }}
      workspacePorts={{ rememberedSigningCredentialStore: store.port }}
    />);
    expect(button("Replace").disabled).toBe(true);
    expect(button("Forget").disabled).toBe(true);
    releaseRemember();
    await screen.findByText(
      "Credential ready for this session. A credential is saved for another API origin."
    );
    expect(button("Replace").disabled).toBe(false);
  });

  it("removes an older remembered credential when its replacement is session-only", async () => {
    const user = userEvent.setup();
    const store = memoryCredentialStore();
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      rememberedSigningCredentialStore: store.port
    }} />);
    await enterRememberedCredential(user);

    await user.click(screen.getByRole("button", { name: "Replace" }));
    await user.click(screen.getByLabelText("Use a credential"));
    await user.paste(CREDENTIAL_JSON);

    await screen.findByText("Credential ready for this session only.");
    expect(store.current()).toBeNull();
  });

  it("keeps durable status honest while restoring only under the stored API origin", async () => {
    const user = userEvent.setup();
    const store = memoryCredentialStore();
    const { rerender } = render(
      <Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
        rememberedSigningCredentialStore: store.port
      }} />
    );
    await enterRememberedCredential(user);

    rerender(<Workspace
      runtimeConfig={{ nmrApiOrigin: "https://other-api.example.test" }}
      workspacePorts={{ rememberedSigningCredentialStore: store.port }}
    />);

    await screen.findByText(
      "Credential ready for this session. A credential is saved for another API origin."
    );

    cleanup();
    render(<Workspace
      runtimeConfig={{ nmrApiOrigin: "https://other-api.example.test" }}
      workspacePorts={{ rememberedSigningCredentialStore: store.port }}
    />);
    await screen.findByLabelText("Use a credential");
    expect(store.current()).not.toBeNull();
  });

  it("preserves a different-origin saved credential for a session-only import", async () => {
    const user = userEvent.setup();
    const store = memoryCredentialStore();
    const { rerender } = render(
      <Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
        rememberedSigningCredentialStore: store.port
      }} />
    );
    await enterRememberedCredential(user);

    rerender(<Workspace
      runtimeConfig={{ nmrApiOrigin: "https://other-api.example.test" }}
      workspacePorts={{ rememberedSigningCredentialStore: store.port }}
    />);
    await screen.findByText(
      "Credential ready for this session. A credential is saved for another API origin."
    );
    await user.click(screen.getByRole("button", { name: "Replace" }));
    await user.click(screen.getByLabelText("Use a credential"));
    await user.paste(CREDENTIAL_JSON);

    await screen.findByText(
      "Credential ready for this session. A credential is saved for another API origin."
    );
    expect(store.current()?.apiOrigin).toBe(RUNTIME_CONFIG.nmrApiOrigin);
  });

  it("reports an unreadable remembered record without blocking manual import", async () => {
    const user = userEvent.setup();
    const store = memoryCredentialStore();
    store.port.read.mockRejectedValueOnce(new Error("invalid record"));
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      rememberedSigningCredentialStore: store.port
    }} />);

    expect((await screen.findByRole("alert")).textContent).toContain(
      "remembered credential could not be read"
    );
    await enterReadyCredential(user);
    expect(screen.getAllByText(CREDENTIAL_ID).length).toBeGreaterThan(0);
  });

  it("forgets the imported credential from memory", async () => {
    const user = userEvent.setup();
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} />);

    await enterReadyCredential(user);
    await screen.findByText("Credential ready for this session only.");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Replace" }));
    const removeItem = vi.spyOn(Storage.prototype, "removeItem");
    removeItem.mockClear();
    await user.click(screen.getByRole("button", { name: "Forget" }));

    expect(screen.queryByText(CREDENTIAL_ID)).toBeNull();
    expect(document.activeElement).toBe(screen.getByLabelText("Use a credential"));
    expect(screen.queryByLabelText("Signature base")).toBeNull();
    expect(removeItem).not.toHaveBeenCalled();
  });

  it("keeps the current credential while a replacement is cancelled", async () => {
    const user = userEvent.setup();
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} />);

    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Replace" }));
    expect(document.activeElement).toBe(screen.getByLabelText("Use a credential"));
    fireEvent.change(screen.getByLabelText("Use a credential"), {
      target: { value: "replacement draft" }
    });
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.getAllByText(CREDENTIAL_ID).length).toBeGreaterThan(0);
    expect(screen.queryByLabelText("Use a credential")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Replace" }));
  });

});

function expectNoCredentialMaterialInLocalStorage(): void {
  expect(Object.keys(window.localStorage)).toEqual([]);
  const stored = JSON.stringify(window.localStorage);
  expect(stored).not.toContain(CREDENTIAL_ID);
  expect(stored).not.toContain(PRIVATE_KEY_PEM);
  expect(stored).not.toContain(CREDENTIAL_JSON);
}

function button(name: string): HTMLButtonElement {
  return screen.getByRole("button", { name }) as HTMLButtonElement;
}

async function enterReadyCredential(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByLabelText("Use a credential"));
  await user.paste(CREDENTIAL_JSON);
  await screen.findAllByText(CREDENTIAL_ID);
}

async function enterRememberedCredential(user: ReturnType<typeof userEvent.setup>) {
  await enterReadyCredential(user);
  await user.click(button("Remember in this browser"));
  await screen.findByText("Credential ready and saved in this browser.");
}

function memoryCredentialStore() {
  let snapshot = {
    revision: 0,
    credentials: []
  } as Awaited<ReturnType<RememberedSigningCredentialStore["read"]>>;
  async function replace(
    expectedRevision: number,
    remembered: RememberedSigningCredential |
      readonly RememberedSigningCredential[] |
      null
  ) {
    if (expectedRevision !== snapshot.revision) {
      return { kind: "conflict" as const, snapshot };
    }
    snapshot = {
      revision: snapshot.revision + 1,
      credentials: remembered === null
        ? []
        : Array.isArray(remembered) ? remembered : [remembered]
    };
    return { kind: "applied" as const, snapshot };
  }
  const port = {
    read: vi.fn(async () => snapshot),
    replace: vi.fn(replace),
    remember: vi.fn((revision: number, remembered: RememberedSigningCredential) => {
      const retained = snapshot.credentials.filter((candidate) =>
        candidate.apiOrigin !== remembered.apiOrigin ||
        candidate.credential.credentialId !== remembered.credential.credentialId ||
        candidate.credential.publicKeyFingerprint !==
          remembered.credential.publicKeyFingerprint
      );
      return port.replace(revision, [...retained, remembered]);
    }),
    remove: vi.fn((
      revision: number,
      identity: RememberedSigningCredentialIdentity
    ) => {
      const retained = snapshot.credentials.filter((remembered) =>
        remembered.apiOrigin !== identity.apiOrigin ||
        remembered.credential.credentialId !== identity.credentialId ||
        remembered.credential.publicKeyFingerprint !== identity.publicKeyFingerprint
      );
      return port.replace(revision, retained.length === 0 ? null : retained);
    })
  };
  return {
    port,
    current: () => snapshot.credentials[0] ?? null,
    all: () => snapshot.credentials,
    snapshot: () => snapshot,
    externalReplace: replace
  };
}

function pauseNextReplacement(
  store: ReturnType<typeof memoryCredentialStore>
): () => void {
  const replaceImmediately = store.port.replace.getMockImplementation();
  if (replaceImmediately === undefined) {
    throw new Error("Missing remembered-credential test store implementation.");
  }
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  store.port.replace.mockImplementationOnce(async (revision, remembered) => {
    await gate;
    return replaceImmediately(revision, remembered);
  });
  return release;
}

function otherUserCredential(
  credential: ImportedSigningCredential
): ImportedSigningCredential {
  return {
    ...credential,
    credentialId: OTHER_CREDENTIAL_ID,
    principalRef: "principal:user:other-user"
  };
}
