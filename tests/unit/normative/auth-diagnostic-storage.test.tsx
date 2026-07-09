// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  AUTH_STORAGE_KEYS,
  readVerboseLogging,
  writeVerboseLogging
} from "../../../src/auth/credential-storage";
import {
  buildRfc9421SigningMaterial,
  type Rfc9421SigningMaterial
} from "../../../src/auth/rfc9421-signing";
import type { AuthProbeResult } from "../../../src/api/auth-probe";
import { AuthDiagnostic } from "../../../src/features/auth-diagnostic/AuthDiagnostic";

const RUNTIME_CONFIG = {
  nmrApiOrigin: "http://127.0.0.1:8000"
};
const HTTPS_RUNTIME_CONFIG = {
  nmrApiOrigin: "https://api.example.test"
};
const SEED_HEX = "00".repeat(32);
const OLD_SEED_HEX = "11".repeat(32);

describe("AuthDiagnostic credential storage", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("keeps a typed credential out of durable storage until a signed probe runs", async () => {
    const user = userEvent.setup();
    render(<AuthDiagnostic runtimeConfig={HTTPS_RUNTIME_CONFIG} />);

    await user.type(screen.getByLabelText("Credential key id"), "credential:test");
    await user.type(screen.getByLabelText("Raw private seed"), SEED_HEX);

    expect(window.localStorage.getItem(AUTH_STORAGE_KEYS.keyId)).toBeNull();
    expect(window.localStorage.getItem(AUTH_STORAGE_KEYS.privateSeedHex)).toBeNull();
  });

  it("defaults to remembering key id only after an intentional probe run", async () => {
    const user = userEvent.setup();
    const runProbe = vi.fn(async (): Promise<AuthProbeResult> => ({
      status: "success",
      httpStatus: 200
    }));
    render(
      <AuthDiagnostic
        runtimeConfig={HTTPS_RUNTIME_CONFIG}
        authPreviewPorts={{ runProbe }}
      />
    );

    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Run signed probe" }));

    await screen.findAllByText("Success (200)");
    expect(window.localStorage.getItem(AUTH_STORAGE_KEYS.keyId)).toBe(
      "credential:test"
    );
    expect(window.localStorage.getItem(AUTH_STORAGE_KEYS.privateSeedHex)).toBeNull();
  });

  it("clears legacy remembered private seeds on load", () => {
    window.localStorage.setItem(AUTH_STORAGE_KEYS.keyId, "credential:old");
    window.localStorage.setItem(AUTH_STORAGE_KEYS.privateSeedHex, OLD_SEED_HEX);
    render(<AuthDiagnostic runtimeConfig={RUNTIME_CONFIG} />);

    expect(inputValue("Credential key id")).toBe("credential:old");
    expect(inputValue("Raw private seed")).toBe("");
    expect(window.localStorage.getItem(AUTH_STORAGE_KEYS.privateSeedHex)).toBeNull();
  });

  it("clears remembered key ids as soon as the visible credential is edited", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(AUTH_STORAGE_KEYS.keyId, "credential:old");
    window.localStorage.setItem(AUTH_STORAGE_KEYS.privateSeedHex, OLD_SEED_HEX);
    render(<AuthDiagnostic runtimeConfig={RUNTIME_CONFIG} />);

    await user.clear(screen.getByLabelText("Raw private seed"));
    await user.type(screen.getByLabelText("Raw private seed"), "00");

    expect(window.localStorage.getItem(AUTH_STORAGE_KEYS.keyId)).toBeNull();
    expect(window.localStorage.getItem(AUTH_STORAGE_KEYS.privateSeedHex)).toBeNull();

    await user.type(screen.getByLabelText("Raw private seed"), "00".repeat(31));

    expect(window.localStorage.getItem(AUTH_STORAGE_KEYS.keyId)).toBeNull();
    expect(window.localStorage.getItem(AUTH_STORAGE_KEYS.privateSeedHex)).toBeNull();
  });

  it("avoids localStorage writes when remember is turned off", async () => {
    const user = userEvent.setup();
    render(<AuthDiagnostic runtimeConfig={RUNTIME_CONFIG} />);

    await user.click(screen.getByLabelText("Remember key id in this browser"));
    await user.type(screen.getByLabelText("Credential key id"), "credential:test");
    await user.type(screen.getByLabelText("Raw private seed"), SEED_HEX);

    expect(window.localStorage.getItem(AUTH_STORAGE_KEYS.keyId)).toBeNull();
    expect(window.localStorage.getItem(AUTH_STORAGE_KEYS.privateSeedHex)).toBeNull();
  });

  it("does not let an in-flight probe persist after remember is turned off", async () => {
    const user = userEvent.setup();
    let releaseSigning: ((value: Rfc9421SigningMaterial) => void) | undefined;
    let signingCalls = 0;
    const buildSigningMaterial = vi.fn(
      async (
        input: Parameters<typeof buildRfc9421SigningMaterial>[0]
      ): Promise<Rfc9421SigningMaterial> => {
        signingCalls += 1;
        if (signingCalls === 1) {
          return buildRfc9421SigningMaterial(input);
        }
        return new Promise<Rfc9421SigningMaterial>((resolve) => {
          releaseSigning = resolve;
        });
      }
    );
    render(
      <AuthDiagnostic
        runtimeConfig={HTTPS_RUNTIME_CONFIG}
        authPreviewPorts={{ buildSigningMaterial }}
      />
    );

    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Run signed probe" }));
    await user.click(screen.getByLabelText("Remember key id in this browser"));
    releaseSigning?.({
      method: "GET",
      url: "https://api.example.test/v1/jobs/job:diagnostic-probe",
      coveredComponents: ["@method", "@authority", "@path", "@query"],
      signatureInputMember:
        '("@method" "@authority" "@path" "@query");created=1;expires=2;nonce="nonce";keyid="credential:test";tag="nmr-api-v1"',
      signatureInputHeader:
        'sig-abc=("@method" "@authority" "@path" "@query");created=1;expires=2;nonce="nonce";keyid="credential:test";tag="nmr-api-v1"',
      signatureBase: '"@method": GET',
      headers: {},
      nonce: { value: "nonce", bytes: new Uint8Array([0]) },
      timestamps: { created: 1, expires: 2 }
    });

    await screen.findByText("No signed request has run.");
    expect(window.localStorage.getItem(AUTH_STORAGE_KEYS.keyId)).toBeNull();
    expect(window.localStorage.getItem(AUTH_STORAGE_KEYS.privateSeedHex)).toBeNull();
  });

  it("clears stored key ids when opting out after loading one", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(AUTH_STORAGE_KEYS.keyId, "credential:old");
    window.localStorage.setItem(AUTH_STORAGE_KEYS.privateSeedHex, SEED_HEX);
    render(<AuthDiagnostic runtimeConfig={RUNTIME_CONFIG} />);

    await user.click(screen.getByLabelText("Remember key id in this browser"));
    await user.clear(screen.getByLabelText("Credential key id"));
    await user.type(screen.getByLabelText("Credential key id"), "credential:new");

    expect(window.localStorage.getItem(AUTH_STORAGE_KEYS.keyId)).toBeNull();
    expect(window.localStorage.getItem(AUTH_STORAGE_KEYS.privateSeedHex)).toBeNull();
    expect(inputValue("Credential key id")).toBe("credential:new");
  });

  it("forgets the exact persisted auth storage keys", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(AUTH_STORAGE_KEYS.keyId, "credential:old");
    window.localStorage.setItem(AUTH_STORAGE_KEYS.privateSeedHex, SEED_HEX);
    render(<AuthDiagnostic runtimeConfig={RUNTIME_CONFIG} />);

    await user.click(screen.getByRole("button", { name: "Forget saved key id" }));

    expect(window.localStorage.getItem(AUTH_STORAGE_KEYS.keyId)).toBeNull();
    expect(window.localStorage.getItem(AUTH_STORAGE_KEYS.privateSeedHex)).toBeNull();
    expect(inputValue("Credential key id")).toBe("");
    expect(inputValue("Raw private seed")).toBe("");
  });

  it("keeps reveal state local and never persists it", async () => {
    const user = userEvent.setup();
    render(<AuthDiagnostic runtimeConfig={RUNTIME_CONFIG} />);

    const keyIdInput = screen.getByLabelText("Credential key id") as HTMLInputElement;
    const seedInput = screen.getByLabelText("Raw private seed") as HTMLInputElement;
    expect(keyIdInput.autocomplete).toBe("off");
    expect(seedInput.type).toBe("password");
    expect(seedInput.autocomplete).toBe("new-password");

    await user.click(screen.getByRole("button", { name: "Reveal" }));

    expect(seedInput.type).toBe("text");
    expect(screen.getByRole("button", { name: "Hide" }).getAttribute("aria-pressed")).toBe(
      "true"
    );
    expect(window.localStorage.getItem("nmr-gui-v1.auth.seed-revealed")).toBeNull();
  });

  it("keeps private seed text out of non-input rendered text", async () => {
    const user = userEvent.setup();
    const { container } = render(<AuthDiagnostic runtimeConfig={RUNTIME_CONFIG} />);

    await user.type(screen.getByLabelText("Raw private seed"), SEED_HEX);

    const nonInputText = Array.from(container.querySelectorAll("*"))
      .filter((element) => element.tagName !== "INPUT")
      .map((element) => element.textContent ?? "")
      .join("\n");
    expect(nonInputText).not.toContain(SEED_HEX);
  });

  it("still renders and accepts session input when localStorage throws", async () => {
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
    await user.type(screen.getByLabelText("Credential key id"), "credential:test");
    await user.type(screen.getByLabelText("Raw private seed"), SEED_HEX);

    expect(inputValue("Credential key id")).toBe("credential:test");
    expect(inputValue("Raw private seed")).toBe(SEED_HEX);
  });

  it("still renders when the localStorage getter throws", async () => {
    const user = userEvent.setup();
    const originalDescriptor = Object.getOwnPropertyDescriptor(window, "localStorage");
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get() {
        throw new DOMException("blocked", "SecurityError");
      }
    });

    try {
      render(<AuthDiagnostic runtimeConfig={RUNTIME_CONFIG} />);
      await user.type(screen.getByLabelText("Credential key id"), "credential:test");

      expect(inputValue("Credential key id")).toBe("credential:test");
    } finally {
      if (originalDescriptor !== undefined) {
        Object.defineProperty(window, "localStorage", originalDescriptor);
      }
    }
  });

  it("persists verbose logging separately from remembered key ids", () => {
    writeVerboseLogging(true);

    expect(readVerboseLogging()).toBe(true);
    expect(window.localStorage.getItem(AUTH_STORAGE_KEYS.verboseLogging)).toBe(
      "true"
    );
    expect(window.localStorage.getItem(AUTH_STORAGE_KEYS.keyId)).toBeNull();
    expect(window.localStorage.getItem(AUTH_STORAGE_KEYS.privateSeedHex)).toBeNull();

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
});

function inputValue(label: string): string {
  return (screen.getByLabelText(label) as HTMLInputElement).value;
}

async function enterReadyCredential(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText("Credential key id"), "credential:test");
  await user.type(screen.getByLabelText("Raw private seed"), SEED_HEX);
  await screen.findByText("Ready");
}
