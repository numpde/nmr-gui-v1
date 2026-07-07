// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { Ed25519Capability } from "../../../src/auth/ed25519-key";
import { AuthDiagnostic } from "../../../src/features/auth-diagnostic/AuthDiagnostic";

const RUNTIME_CONFIG = {
  nmrApiOrigin: "https://api.example.test"
};
const SEED_HEX = Array.from({ length: 32 }, (_, index) =>
  index.toString(16).padStart(2, "0")
).join("");

describe("AuthDiagnostic signing preview", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it("shows a local signing preview without exposing the private seed outside the input", async () => {
    const user = userEvent.setup();
    const { container } = render(<AuthDiagnostic runtimeConfig={RUNTIME_CONFIG} />);

    await user.type(screen.getByLabelText("Credential key id"), "credential:test");
    await user.type(screen.getByLabelText("Raw private seed"), SEED_HEX);

    await waitFor(() => {
      expect(screen.getByText("Ready")).toBeTruthy();
    });

    expect(screen.getByText("credential:test")).toBeTruthy();
    expect(screen.getByText("oFCDfYUHBYLM9zlLCYiEfMMSy4glm4lImfbyOc8XkaU")).toBeTruthy();
    const signatureBase = screen.getByLabelText("Signature base") as HTMLTextAreaElement;
    const signedHeaders = screen.getByLabelText("Signed headers") as HTMLTextAreaElement;
    expect(signatureBase.value).toContain('"@method": GET');
    expect(signatureBase.value).toContain('"@authority": api.example.test');
    expect(signatureBase.value).toContain('"@path": /v1/jobs/job:preview');
    expect(signatureBase.value).toContain('"@query": ?');
    expect(signatureBase.value).toContain('"@signature-params":');
    expect(signedHeaders.value).toContain('"Signature-Input": "[redacted]"');
    expect(signedHeaders.value).toContain('"Signature": "[redacted]"');

    const nonInputText = Array.from(container.querySelectorAll("*"))
      .filter((element) => element.tagName !== "INPUT")
      .map((element) => element.textContent ?? "")
      .join("\n");
    expect(nonInputText).not.toContain(SEED_HEX);
    for (const field of Array.from(
      container.querySelectorAll("textarea")
    ) as HTMLTextAreaElement[]) {
      expect(field.value).not.toContain(SEED_HEX);
    }
  });

  it("shows an explicit HTTPS-required state for local HTTP API origins", async () => {
    const user = userEvent.setup();
    render(<AuthDiagnostic runtimeConfig={{ nmrApiOrigin: "http://127.0.0.1:8000" }} />);

    await user.type(screen.getByLabelText("Credential key id"), "credential:test");
    await user.type(screen.getByLabelText("Raw private seed"), SEED_HEX);

    await waitFor(() => {
      expect(screen.getByText("Signed requests require an HTTPS API origin.")).toBeTruthy();
    });
  });

  it("shows unsupported-browser state from the component preview path", async () => {
    const user = userEvent.setup();
    render(
      <AuthDiagnostic
        runtimeConfig={RUNTIME_CONFIG}
        authPreviewPorts={{
          detectCapability: async (): Promise<Ed25519Capability> => ({
            status: "unsupported",
            reason: "ed25519-unavailable"
          })
        }}
      />
    );

    await user.type(screen.getByLabelText("Credential key id"), "credential:test");
    await user.type(screen.getByLabelText("Raw private seed"), SEED_HEX);

    await waitFor(() => {
      expect(screen.getByText("Native Web Crypto Ed25519 is unavailable.")).toBeTruthy();
    });
  });
});
