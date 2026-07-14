// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AuthenticationVerificationResult } from "../../../src/api/authentication-verification";
import {
  readVerboseLogging,
  writeVerboseLogging
} from "../../../src/diagnostics/verbose-preference-storage";
import { AuthDiagnostic } from "../../../src/features/auth-diagnostic/AuthDiagnostic";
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
    render(<AuthDiagnostic runtimeConfig={RUNTIME_CONFIG} />);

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
      <AuthDiagnostic
        runtimeConfig={RUNTIME_CONFIG}
        authPreviewPorts={{ runAuthenticationVerification }}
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

  it("forgets the imported credential from memory", async () => {
    const user = userEvent.setup();
    render(<AuthDiagnostic runtimeConfig={RUNTIME_CONFIG} />);

    await enterReadyCredential(user);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Replace" }));
    const removeItem = vi.spyOn(Storage.prototype, "removeItem");
    removeItem.mockClear();
    await user.click(screen.getByRole("button", { name: "Forget" }));

    expect(screen.queryByText(CREDENTIAL_ID)).toBeNull();
    expect(document.activeElement).toBe(screen.getByLabelText("API client-signing JSON"));
    expect(screen.queryByLabelText("Signature base")).toBeNull();
    expect(removeItem).not.toHaveBeenCalled();
  });

  it("keeps the current credential while a replacement is cancelled", async () => {
    const user = userEvent.setup();
    render(<AuthDiagnostic runtimeConfig={RUNTIME_CONFIG} />);

    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Replace" }));
    expect(document.activeElement).toBe(screen.getByLabelText("API client-signing JSON"));
    await user.click(screen.getByRole("button", { name: "Paste JSON" }));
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

    render(<AuthDiagnostic runtimeConfig={RUNTIME_CONFIG} />);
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

async function enterReadyCredential(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Paste JSON" }));
  fireEvent.change(screen.getByLabelText("Credential JSON"), {
    target: { value: CREDENTIAL_JSON }
  });
  await user.click(screen.getByRole("button", { name: "Import pasted JSON" }));
  await waitFor(() => {
    expect(screen.getByText("Ready")).toBeTruthy();
  });
}
