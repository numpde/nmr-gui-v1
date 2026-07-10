// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AuthProbeResult } from "../../../src/api/auth-probe";
import { clearLegacyCredentialStorage } from "../../../src/auth/legacy-credential-cleanup";
import {
  readVerboseLogging,
  writeVerboseLogging
} from "../../../src/diagnostics/verbose-preference-storage";
import { AuthDiagnostic } from "../../../src/features/auth-diagnostic/AuthDiagnostic";

const RUNTIME_CONFIG = {
  nmrApiOrigin: "https://api.example.test"
};
const PRIVATE_KEY_PEM = `-----BEGIN PRIVATE KEY-----
MC4CAQAwBQYDK2VwBCIEIAABAgMEBQYHCAkKCwwNDg8QERITFBUWFxgZGhscHR4f
-----END PRIVATE KEY-----
`;
const CREDENTIAL_JSON = JSON.stringify({
  schema_id: "nmr.authority_bootstrap.client_signing.v1",
  profile: "dev",
  principal_ref: "principal:nmr-dev",
  credential_ref: "credential:nmr-dev-ed25519",
  algorithm: "ed25519",
  private_key_pkcs8_pem: PRIVATE_KEY_PEM,
  public_key_spki_der_b64:
    "MCowBQYDK2VwAyEAA6EHv/POEL4dcN0Y50vAmWfk1jCbpQ1fHdyGZBJVMbg="
});
const CREDENTIAL_ID = "credential:nmr-dev-ed25519";
const LEGACY_KEY_ID = "nmr-gui-v1.auth.key-id";
const LEGACY_PRIVATE_SEED = "nmr-gui-v1.auth.private-seed-hex";
const VERBOSE_LOGGING_KEY = "nmr-gui-v1.auth.verbose-logging";

describe("AuthDiagnostic credential storage", () => {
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

    expect(window.localStorage.getItem(LEGACY_KEY_ID)).toBeNull();
    expect(window.localStorage.getItem(LEGACY_PRIVATE_SEED)).toBeNull();
    expect(JSON.stringify(window.localStorage)).not.toContain(CREDENTIAL_ID);
    expect(JSON.stringify(window.localStorage)).not.toContain(PRIVATE_KEY_PEM);
    expect(JSON.stringify(window.localStorage)).not.toContain(CREDENTIAL_JSON);
  });

  it("does not persist imported credentials after a signed probe", async () => {
    const user = userEvent.setup();
    const runProbe = vi.fn(async (): Promise<AuthProbeResult> => ({
      status: "success",
      httpStatus: 200
    }));
    render(
      <AuthDiagnostic
        runtimeConfig={RUNTIME_CONFIG}
        authPreviewPorts={{ runProbe }}
      />
    );

    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Run signed probe" }));
    await screen.findAllByText("Success (200)");

    expect(runProbe).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem(LEGACY_KEY_ID)).toBeNull();
    expect(window.localStorage.getItem(LEGACY_PRIVATE_SEED)).toBeNull();
  });

  it("clears legacy credential storage on load", () => {
    window.localStorage.setItem(LEGACY_KEY_ID, "credential:old");
    window.localStorage.setItem(LEGACY_PRIVATE_SEED, "legacy-secret");

    render(<AuthDiagnostic runtimeConfig={RUNTIME_CONFIG} />);

    expect(window.localStorage.getItem(LEGACY_KEY_ID)).toBeNull();
    expect(window.localStorage.getItem(LEGACY_PRIVATE_SEED)).toBeNull();
    expect(screen.queryByText("credential:old")).toBeNull();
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
    expect(window.localStorage.getItem(LEGACY_KEY_ID)).toBeNull();
    expect(window.localStorage.getItem(LEGACY_PRIVATE_SEED)).toBeNull();

    writeVerboseLogging(false);
    expect(readVerboseLogging()).toBe(false);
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

  it("attempts each legacy key independently when removal fails", () => {
    const removed: string[] = [];
    const storage = {
      removeItem(key: string) {
        removed.push(key);
        if (key === LEGACY_KEY_ID) {
          throw new Error("blocked");
        }
      }
    } as unknown as Storage;

    clearLegacyCredentialStorage(storage);

    expect(removed).toEqual([LEGACY_KEY_ID, LEGACY_PRIVATE_SEED]);
  });
});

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
