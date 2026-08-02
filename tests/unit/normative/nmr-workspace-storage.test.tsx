// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
  RememberedSigningCredentialStore
} from "../../../src/auth/remembered-signing-credential";
import {
  CLIENT_SIGNING_CREDENTIAL_ID as CREDENTIAL_ID,
  CLIENT_SIGNING_JSON as CREDENTIAL_JSON,
  CLIENT_SIGNING_PRIVATE_KEY_PEM as PRIVATE_KEY_PEM,
  credentialRef
} from "../helpers/client-signing-credential";
import {
  NmrWorkspace
} from "../helpers/workspace-ports";

const RUNTIME_CONFIG = {
  nmrApiOrigin: "https://api.example.test"
};
const OTHER_CREDENTIAL_ID = credentialRef("credential:user:other-user:initial");

describe("NMR workspace credential storage", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  afterEach(cleanup);

  it("keeps imported credential material out of localStorage", async () => {
    const user = userEvent.setup();
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} />);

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
      <NmrWorkspace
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

  it("remembers a non-extractable signing capability and restores it", async () => {
    const user = userEvent.setup();
    const store = memoryCredentialStore();
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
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
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      rememberedSigningCredentialStore: store.port
    }} />);

    await screen.findByText("Credential ready and saved in this browser.");
    expect(screen.queryByLabelText("Credential JSON")).toBeNull();
    expect(store.port.read).toHaveBeenCalledWith();
  });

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
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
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
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      rememberedSigningCredentialStore: store.port
    }} />);
    await waitFor(() => expect(store.port.read).toHaveBeenCalledOnce());
    const editor = screen.getByLabelText("Credential JSON");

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
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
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
      name: "Keep session-only"
    });
    expect(keep).toBe(remember);
    expect(document.activeElement).toBe(keep);

    const releaseKeep = pauseNextReplacement(store);
    await user.click(keep);
    expect(button("Keep session-only")).toBe(keep);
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
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      rememberedSigningCredentialStore: store.port
    }} />);
    await enterRememberedCredential(user);

    await user.click(screen.getByRole("button", { name: "Forget" }));

    await screen.findByLabelText("Credential JSON");
    expect(store.port.replace).toHaveBeenCalledWith(expect.any(Number), null);
    expect(store.current()).toBeNull();
  });

  it("reconciles browser-wide retention on focus without replacing the live credential", async () => {
    const user = userEvent.setup();
    const store = memoryCredentialStore();
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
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
    expect(button("Keep session-only")).toBeTruthy();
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

    await user.click(screen.getByRole("button", {
      name: "Keep session-only"
    }));
    await screen.findByText("Credential ready for this session only.");
    expect(screen.getAllByText(CREDENTIAL_ID).length).toBeGreaterThan(0);
    expect(store.current()).toBeNull();
  });

  it("requires an explicit retry after another tab wins credential retention", async () => {
    const user = userEvent.setup();
    const store = memoryCredentialStore();
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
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

  it("does not let a stale Forget remove another tab's newer credential", async () => {
    const user = userEvent.setup();
    const store = memoryCredentialStore();
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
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
    expect((await screen.findByRole("alert")).textContent).toContain(
      "newer browser value was not removed"
    );
    expect(screen.queryByLabelText("Credential JSON")).toBeNull();
    expect(store.current()?.credential.credentialId)
      .toBe(OTHER_CREDENTIAL_ID);

    await user.click(screen.getByRole("button", { name: "Forget" }));
    await screen.findByLabelText("Credential JSON");
    expect(store.current()).toBeNull();
  });

  it("accepts a Forget already completed by another tab", async () => {
    const user = userEvent.setup();
    const store = memoryCredentialStore();
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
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
    await screen.findByLabelText("Credential JSON");
    expect(store.current()).toBeNull();
  });

  it("reports unknown retention when cross-origin session-only cleanup fails", async () => {
    const user = userEvent.setup();
    const store = memoryCredentialStore();
    const { rerender } = render(
      <NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
        rememberedSigningCredentialStore: store.port
      }} />
    );
    await enterRememberedCredential(user);

    rerender(<NmrWorkspace
      runtimeConfig={{ nmrApiOrigin: "https://other-api.example.test" }}
      workspacePorts={{ rememberedSigningCredentialStore: store.port }}
    />);
    await screen.findByText(
      "Credential ready for this session. A credential is saved for another API origin."
    );
    store.port.replace.mockRejectedValueOnce(new Error("storage denied"));
    await user.click(screen.getByRole("button", { name: "Replace" }));
    await user.click(screen.getByLabelText("Credential JSON"));
    await user.paste(CREDENTIAL_JSON);

    expect((await screen.findByRole("alert")).textContent).toContain(
      "could not remove a previously remembered credential"
    );
    expect(screen.getByText(
      "Credential ready for this session. Browser storage status is unknown."
    )).toBeTruthy();
    expect(store.current()).not.toBeNull();

    await user.click(screen.getByRole("button", {
      name: "Keep session-only"
    }));
    await screen.findByText("Credential ready for this session only.");
    expect(store.current()).toBeNull();
  });

  it("keeps a failed remember explicit while retaining the session credential", async () => {
    const user = userEvent.setup();
    const store = memoryCredentialStore();
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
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
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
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
      <NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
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
    rerender(<NmrWorkspace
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
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      rememberedSigningCredentialStore: store.port
    }} />);
    await enterRememberedCredential(user);

    await user.click(screen.getByRole("button", { name: "Replace" }));
    await user.click(screen.getByLabelText("Credential JSON"));
    await user.paste(CREDENTIAL_JSON);

    await screen.findByText("Credential ready for this session only.");
    expect(store.current()).toBeNull();
  });

  it("keeps durable status honest while restoring only under the stored API origin", async () => {
    const user = userEvent.setup();
    const store = memoryCredentialStore();
    const { rerender } = render(
      <NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
        rememberedSigningCredentialStore: store.port
      }} />
    );
    await enterRememberedCredential(user);

    rerender(<NmrWorkspace
      runtimeConfig={{ nmrApiOrigin: "https://other-api.example.test" }}
      workspacePorts={{ rememberedSigningCredentialStore: store.port }}
    />);

    await screen.findByText(
      "Credential ready for this session. A credential is saved for another API origin."
    );

    cleanup();
    render(<NmrWorkspace
      runtimeConfig={{ nmrApiOrigin: "https://other-api.example.test" }}
      workspacePorts={{ rememberedSigningCredentialStore: store.port }}
    />);
    await screen.findByLabelText("Credential JSON");
    expect(store.current()).not.toBeNull();
  });

  it("removes a different-origin remembered capability for a session-only import", async () => {
    const user = userEvent.setup();
    const store = memoryCredentialStore();
    const { rerender } = render(
      <NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
        rememberedSigningCredentialStore: store.port
      }} />
    );
    await enterRememberedCredential(user);

    rerender(<NmrWorkspace
      runtimeConfig={{ nmrApiOrigin: "https://other-api.example.test" }}
      workspacePorts={{ rememberedSigningCredentialStore: store.port }}
    />);
    await screen.findByText(
      "Credential ready for this session. A credential is saved for another API origin."
    );
    await user.click(screen.getByRole("button", { name: "Replace" }));
    await user.click(screen.getByLabelText("Credential JSON"));
    await user.paste(CREDENTIAL_JSON);

    await screen.findByText("Credential ready for this session only.");
    expect(store.port.replace).toHaveBeenCalledWith(expect.any(Number), null);
    expect(store.current()).toBeNull();
  });

  it("reports an unreadable remembered record without blocking manual import", async () => {
    const user = userEvent.setup();
    const store = memoryCredentialStore();
    store.port.read.mockRejectedValueOnce(new Error("invalid record"));
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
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
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} />);

    await enterReadyCredential(user);
    await screen.findByText("Credential ready for this session only.");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Replace" }));
    const removeItem = vi.spyOn(Storage.prototype, "removeItem");
    removeItem.mockClear();
    await user.click(screen.getByRole("button", { name: "Forget" }));

    expect(screen.queryByText(CREDENTIAL_ID)).toBeNull();
    expect(document.activeElement).toBe(screen.getByLabelText("Credential JSON"));
    expect(screen.queryByLabelText("Signature base")).toBeNull();
    expect(removeItem).not.toHaveBeenCalled();
  });

  it("keeps the current credential while a replacement is cancelled", async () => {
    const user = userEvent.setup();
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} />);

    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Replace" }));
    expect(document.activeElement).toBe(screen.getByLabelText("Credential JSON"));
    fireEvent.change(screen.getByLabelText("Credential JSON"), {
      target: { value: "replacement draft" }
    });
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.getAllByText(CREDENTIAL_ID).length).toBeGreaterThan(0);
    expect(screen.queryByLabelText("Credential JSON")).toBeNull();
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
  await user.click(screen.getByLabelText("Credential JSON"));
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
    remembered: null
  } as Awaited<ReturnType<RememberedSigningCredentialStore["read"]>>;
  async function replace(
    expectedRevision: number,
    remembered: Parameters<RememberedSigningCredentialStore["replace"]>[1]
  ) {
    if (expectedRevision !== snapshot.revision) {
      return { kind: "conflict" as const, snapshot };
    }
    snapshot = {
      revision: snapshot.revision + 1,
      remembered
    };
    return { kind: "replaced" as const, snapshot };
  }
  const port = {
    read: vi.fn(async () => snapshot),
    replace: vi.fn(replace)
  } satisfies RememberedSigningCredentialStore;
  return {
    port,
    current: () => snapshot.remembered,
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
