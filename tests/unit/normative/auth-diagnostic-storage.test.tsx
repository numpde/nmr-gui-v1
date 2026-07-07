// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  AUTH_STORAGE_KEYS,
  readVerboseLogging,
  writeVerboseLogging
} from "../../../src/auth/credential-storage";
import { AuthDiagnostic } from "../../../src/features/auth-diagnostic/AuthDiagnostic";

const RUNTIME_CONFIG = {
  nmrApiOrigin: "http://127.0.0.1:8000"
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

  it("defaults to remembering key id and private seed in this browser", async () => {
    const user = userEvent.setup();
    render(<AuthDiagnostic runtimeConfig={RUNTIME_CONFIG} />);

    await user.type(screen.getByLabelText("Credential key id"), "credential:test");
    await user.type(screen.getByLabelText("Raw private seed"), SEED_HEX);

    expect(window.localStorage.getItem(AUTH_STORAGE_KEYS.keyId)).toBe(
      "credential:test"
    );
    expect(window.localStorage.getItem(AUTH_STORAGE_KEYS.privateSeedHex)).toBe(
      SEED_HEX
    );
  });

  it("keeps partial credential edits out of durable browser storage", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(AUTH_STORAGE_KEYS.keyId, "credential:old");
    window.localStorage.setItem(AUTH_STORAGE_KEYS.privateSeedHex, OLD_SEED_HEX);
    render(<AuthDiagnostic runtimeConfig={RUNTIME_CONFIG} />);

    await user.clear(screen.getByLabelText("Raw private seed"));
    await user.type(screen.getByLabelText("Raw private seed"), "00");

    expect(window.localStorage.getItem(AUTH_STORAGE_KEYS.keyId)).toBeNull();
    expect(window.localStorage.getItem(AUTH_STORAGE_KEYS.privateSeedHex)).toBeNull();

    await user.type(screen.getByLabelText("Raw private seed"), "00".repeat(31));

    expect(window.localStorage.getItem(AUTH_STORAGE_KEYS.keyId)).toBe(
      "credential:old"
    );
    expect(window.localStorage.getItem(AUTH_STORAGE_KEYS.privateSeedHex)).toBe(
      SEED_HEX
    );
  });

  it("avoids localStorage writes when remember is turned off", async () => {
    const user = userEvent.setup();
    render(<AuthDiagnostic runtimeConfig={RUNTIME_CONFIG} />);

    await user.click(screen.getByLabelText("Remember in this browser"));
    await user.type(screen.getByLabelText("Credential key id"), "credential:test");
    await user.type(screen.getByLabelText("Raw private seed"), SEED_HEX);

    expect(window.localStorage.getItem(AUTH_STORAGE_KEYS.keyId)).toBeNull();
    expect(window.localStorage.getItem(AUTH_STORAGE_KEYS.privateSeedHex)).toBeNull();
  });

  it("clears stored credentials when opting out after remembered load", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(AUTH_STORAGE_KEYS.keyId, "credential:old");
    window.localStorage.setItem(AUTH_STORAGE_KEYS.privateSeedHex, SEED_HEX);
    render(<AuthDiagnostic runtimeConfig={RUNTIME_CONFIG} />);

    await user.click(screen.getByLabelText("Remember in this browser"));
    await user.clear(screen.getByLabelText("Credential key id"));
    await user.type(screen.getByLabelText("Credential key id"), "credential:new");

    expect(window.localStorage.getItem(AUTH_STORAGE_KEYS.keyId)).toBeNull();
    expect(window.localStorage.getItem(AUTH_STORAGE_KEYS.privateSeedHex)).toBeNull();
    expect(inputValue("Credential key id")).toBe("credential:new");
  });

  it("forgets the exact persisted credential keys", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(AUTH_STORAGE_KEYS.keyId, "credential:old");
    window.localStorage.setItem(AUTH_STORAGE_KEYS.privateSeedHex, SEED_HEX);
    render(<AuthDiagnostic runtimeConfig={RUNTIME_CONFIG} />);

    await user.click(screen.getByRole("button", { name: "Forget saved credential" }));

    expect(window.localStorage.getItem(AUTH_STORAGE_KEYS.keyId)).toBeNull();
    expect(window.localStorage.getItem(AUTH_STORAGE_KEYS.privateSeedHex)).toBeNull();
    expect(inputValue("Credential key id")).toBe("");
    expect(inputValue("Raw private seed")).toBe("");
  });

  it("keeps reveal state local and never persists it", async () => {
    const user = userEvent.setup();
    render(<AuthDiagnostic runtimeConfig={RUNTIME_CONFIG} />);

    const seedInput = screen.getByLabelText("Raw private seed") as HTMLInputElement;
    expect(seedInput.type).toBe("password");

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

  it("persists verbose logging separately from remembered credentials", () => {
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
