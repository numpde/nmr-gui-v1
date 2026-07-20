// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  AuthenticationVerificationResult
} from "../../../src/api/authentication-verification";
import {
  readVerboseLogging,
  writeVerboseLogging
} from "../../../src/diagnostics/verbose-preference-storage";
import type { ImportedSigningCredential } from "../../../src/auth/client-signing-credential";
import type {
  RememberedSigningCredentialStore
} from "../../../src/auth/remembered-signing-credential";
import { NmrWorkspace } from "../../../src/features/workspace/NmrWorkspace";
import {
  CLIENT_SIGNING_CREDENTIAL_ID as CREDENTIAL_ID,
  CLIENT_SIGNING_JSON as CREDENTIAL_JSON,
  CLIENT_SIGNING_PRIVATE_KEY_PEM as PRIVATE_KEY_PEM
} from "../helpers/client-signing-credential";

const RUNTIME_CONFIG = {
  nmrApiOrigin: "https://api.example.test"
};
const VERBOSE_LOGGING_KEY = "nmr-gui-v1.auth.verbose-logging";

describe("NMR workspace credential storage", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("keeps imported credential material out of durable storage", async () => {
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
    await screen.findAllByText("API authenticated the signed request (204)");

    expect(runAuthenticationVerification).toHaveBeenCalledTimes(1);
    expectNoCredentialMaterialInLocalStorage();
  });

  it("remembers a non-extractable signing capability and restores it", async () => {
    const user = userEvent.setup();
    const store = memoryCredentialStore();
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      rememberedSigningCredentialStore: store.port
    }} />);

    await user.click(screen.getByLabelText(
      "Remember this credential in this browser"
    ));
    await enterReadyCredential(user);
    await screen.findByText("Ed25519 ready / remembered in this browser");
    expect(store.port.remember).toHaveBeenCalledOnce();
    const remembered = store.port.remember.mock.calls[0]?.[1];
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

    await screen.findByText("Ed25519 ready / remembered in this browser");
    expect(screen.queryByLabelText("Credential JSON")).toBeNull();
    expect(store.port.read).toHaveBeenCalledWith();
  });

  it("forgets durable and in-memory credential authority together", async () => {
    const user = userEvent.setup();
    const store = memoryCredentialStore();
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      rememberedSigningCredentialStore: store.port
    }} />);
    await user.click(screen.getByLabelText(
      "Remember this credential in this browser"
    ));
    await enterReadyCredential(user);
    await screen.findByText("Ed25519 ready / remembered in this browser");

    await user.click(screen.getByRole("button", { name: "Forget" }));

    await screen.findByLabelText("Credential JSON");
    expect(store.port.forget).toHaveBeenCalled();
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
    await user.click(screen.getByLabelText(
      "Remember this credential in this browser"
    ));
    await enterReadyCredential(user);
    await screen.findByText("Ed25519 ready / remembered in this browser");

    rerender(<NmrWorkspace
      runtimeConfig={{ nmrApiOrigin: "https://other-api.example.test" }}
      workspacePorts={{ rememberedSigningCredentialStore: store.port }}
    />);
    await screen.findByText(
      "Ed25519 ready / remembered for another API origin"
    );
    store.port.forget.mockRejectedValueOnce(new Error("storage denied"));
    await user.click(screen.getByRole("button", { name: "Replace" }));
    await user.click(screen.getByLabelText(
      "Remember this credential in this browser"
    ));
    await user.click(screen.getByLabelText("Credential JSON"));
    await user.paste(CREDENTIAL_JSON);

    expect((await screen.findByRole("alert")).textContent).toContain(
      "could not remove a previously remembered credential"
    );
    expect(screen.getByText(
      "Ed25519 ready / browser retention unknown"
    )).toBeTruthy();
    expect(store.current()).not.toBeNull();
  });

  it("keeps a failed remember explicit while retaining the session credential", async () => {
    const user = userEvent.setup();
    const store = memoryCredentialStore();
    store.port.remember.mockRejectedValueOnce(new Error("storage denied"));
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      rememberedSigningCredentialStore: store.port
    }} />);
    await user.click(screen.getByLabelText(
      "Remember this credential in this browser"
    ));

    await enterReadyCredential(user);

    expect((await screen.findByRole("alert")).textContent).toContain(
      "browser retention could not be confirmed"
    );
    expect(screen.getByText(
      "Ed25519 ready / browser retention unknown"
    )).toBeTruthy();
    expect(screen.getAllByText(CREDENTIAL_ID).length).toBeGreaterThan(0);
  });

  it("keeps a remembered credential loaded when durable deletion fails", async () => {
    const user = userEvent.setup();
    const store = memoryCredentialStore();
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      rememberedSigningCredentialStore: store.port
    }} />);
    await user.click(screen.getByLabelText(
      "Remember this credential in this browser"
    ));
    await enterReadyCredential(user);
    await screen.findByText("Ed25519 ready / remembered in this browser");
    store.port.forget.mockRejectedValueOnce(new Error("storage denied"));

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
    let releaseRemember: (() => void) | undefined;
    const rememberGate = new Promise<void>((resolve) => {
      releaseRemember = resolve;
    });
    const rememberImmediately = store.port.remember.getMockImplementation();
    if (rememberImmediately === undefined) {
      throw new Error("Missing remembered-credential test store implementation.");
    }
    store.port.remember.mockImplementationOnce(async (apiOrigin, credential) => {
      await rememberGate;
      await rememberImmediately(apiOrigin, credential);
    });
    const { rerender } = render(
      <NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
        rememberedSigningCredentialStore: store.port
      }} />
    );
    await user.click(screen.getByLabelText(
      "Remember this credential in this browser"
    ));

    await enterReadyCredential(user);

    expect(button("Replace").disabled).toBe(true);
    expect(button("Forget").disabled).toBe(true);
    rerender(<NmrWorkspace
      runtimeConfig={{ nmrApiOrigin: "https://other-api.example.test" }}
      workspacePorts={{ rememberedSigningCredentialStore: store.port }}
    />);
    expect(button("Replace").disabled).toBe(true);
    expect(button("Forget").disabled).toBe(true);
    releaseRemember?.();
    await screen.findByText(
      "Ed25519 ready / remembered for another API origin"
    );
    expect(button("Replace").disabled).toBe(false);
  });

  it("removes an older remembered credential when its replacement is session-only", async () => {
    const user = userEvent.setup();
    const store = memoryCredentialStore();
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      rememberedSigningCredentialStore: store.port
    }} />);
    await user.click(screen.getByLabelText(
      "Remember this credential in this browser"
    ));
    await enterReadyCredential(user);
    await screen.findByText("Ed25519 ready / remembered in this browser");

    await user.click(screen.getByRole("button", { name: "Replace" }));
    await user.click(screen.getByLabelText(
      "Remember this credential in this browser"
    ));
    await user.click(screen.getByLabelText("Credential JSON"));
    await user.paste(CREDENTIAL_JSON);

    await screen.findByText("Ed25519 ready / this session only");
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
    await user.click(screen.getByLabelText(
      "Remember this credential in this browser"
    ));
    await enterReadyCredential(user);
    await screen.findByText("Ed25519 ready / remembered in this browser");

    rerender(<NmrWorkspace
      runtimeConfig={{ nmrApiOrigin: "https://other-api.example.test" }}
      workspacePorts={{ rememberedSigningCredentialStore: store.port }}
    />);

    await screen.findByText(
      "Ed25519 ready / remembered for another API origin"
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
    await user.click(screen.getByLabelText(
      "Remember this credential in this browser"
    ));
    await enterReadyCredential(user);
    await screen.findByText("Ed25519 ready / remembered in this browser");

    rerender(<NmrWorkspace
      runtimeConfig={{ nmrApiOrigin: "https://other-api.example.test" }}
      workspacePorts={{ rememberedSigningCredentialStore: store.port }}
    />);
    await screen.findByText(
      "Ed25519 ready / remembered for another API origin"
    );
    await user.click(screen.getByRole("button", { name: "Replace" }));
    await user.click(screen.getByLabelText(
      "Remember this credential in this browser"
    ));
    await user.click(screen.getByLabelText("Credential JSON"));
    await user.paste(CREDENTIAL_JSON);

    await screen.findByText("Ed25519 ready / this session only");
    expect(store.port.forget).toHaveBeenCalled();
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
    await screen.findByText("Ed25519 ready / this session only");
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

  it("still imports in a session when localStorage operations throw", async () => {
    const user = userEvent.setup();
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });

    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} />);
    await enterReadyCredential(user);

    expect(screen.getAllByText(CREDENTIAL_ID).length).toBeGreaterThan(0);
  });

  it("keeps verbose logging separate from credentials", () => {
    writeVerboseLogging(true);

    expect(readVerboseLogging()).toBe(true);
    expect(window.localStorage.getItem(VERBOSE_LOGGING_KEY)).toBe("true");
    expectNoCredentialMaterialInLocalStorage([VERBOSE_LOGGING_KEY]);

    writeVerboseLogging(false);
    expect(readVerboseLogging()).toBe(false);
    expect(window.localStorage.getItem(VERBOSE_LOGGING_KEY)).toBeNull();
  });

  it("treats verbose logging as off when localStorage throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });

    expect(readVerboseLogging()).toBe(false);
    expect(() => writeVerboseLogging(true)).not.toThrow();
  });
});

function expectNoCredentialMaterialInLocalStorage(
  allowedKeys: readonly string[] = []
): void {
  expect(Object.keys(window.localStorage).sort()).toEqual([...allowedKeys].sort());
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
  await waitFor(() => {
    expect(screen.getByText("Ready")).toBeTruthy();
  });
}

function memoryCredentialStore() {
  let remembered: Readonly<{
    apiOrigin: string;
    credential: ImportedSigningCredential;
  }> | null = null;
  const port = {
    read: vi.fn(async () => remembered),
    remember: vi.fn(async (
      apiOrigin: string,
      credential: ImportedSigningCredential
    ) => {
      remembered = { apiOrigin, credential };
    }),
    forget: vi.fn(async () => {
      remembered = null;
    })
  } satisfies RememberedSigningCredentialStore;
  return { port, current: () => remembered };
}
