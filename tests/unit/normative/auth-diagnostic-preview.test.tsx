// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  AuthProbeResult,
  SignedAuthProbeRequest
} from "../../../src/api/auth-probe";
import type { Ed25519Capability } from "../../../src/auth/ed25519-key";
import { AUTH_STORAGE_KEYS } from "../../../src/auth/credential-storage";
import { signRfc9421SigningMaterial } from "../../../src/auth/rfc9421-signing";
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
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("shows local signing material without exposing the private seed outside the input", async () => {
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
    const headersToSign = screen.getByLabelText("Headers to sign") as HTMLTextAreaElement;
    expect(signatureBase.value).toContain('"@method": GET');
    expect(signatureBase.value).toContain('"@authority": api.example.test');
    expect(signatureBase.value).toContain('"@path": /v1/jobs/job:diagnostic-probe');
    expect(signatureBase.value).toContain('"@query": ?');
    expect(signatureBase.value).toContain('"@signature-params":');
    expect(headersToSign.value).toBe("{}");
    expect(screen.getByText("https://api.example.test/v1/jobs/job:diagnostic-probe")).toBeTruthy();
    expect(
      (screen.getByLabelText("Request and response details") as HTMLTextAreaElement)
        .value
    ).toBe("No probe has run.");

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

  it("does not create a signature until the user runs the probe", async () => {
    const user = userEvent.setup();
    const signSigningMaterial = vi.fn(signRfc9421SigningMaterial);
    render(
      <AuthDiagnostic
        runtimeConfig={RUNTIME_CONFIG}
        authPreviewPorts={{ signSigningMaterial }}
      />
    );

    await enterReadyCredential(user);
    expect(signSigningMaterial).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Run signed probe" }));
    await waitFor(() => {
      expect(signSigningMaterial).toHaveBeenCalledTimes(1);
    });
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

  it("runs the signed probe and keeps developer details redacted", async () => {
    const user = userEvent.setup();
    const runProbe = vi.fn(async (): Promise<AuthProbeResult> => ({
      status: "reached-absent-job",
      httpStatus: 404,
      problem: {
        status: 404,
        title: `Job not found ${SEED_HEX} credential:test sig-abc=:secret:`,
        detail: `echoed ${SEED_HEX} Signature sig-abc=:secret:`
      }
    }));
    const { container } = render(
      <AuthDiagnostic
        runtimeConfig={RUNTIME_CONFIG}
        authPreviewPorts={{ runProbe }}
      />
    );

    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Run signed probe" }));

    await waitFor(() => {
      expect(screen.getAllByText("Signed route reached (404)").length).toBeGreaterThan(
        0
      );
    });
    expect(runProbe).toHaveBeenCalledWith({
      method: "GET",
      url: "https://api.example.test/v1/jobs/job:diagnostic-probe",
      headers: expect.objectContaining({
        "Signature-Input": expect.stringContaining("sig-abc="),
        Signature: expect.stringContaining("sig-abc=:")
      })
    });

    const details = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    expect(details.value).toContain('"responseStatus": 404');
    expect(details.value).toContain('"problemTitle": "Job not found [redacted]');
    expect(details.value).toContain('"Signature-Input": "[redacted]"');
    expect(details.value).toContain('"Signature": "[redacted]"');
    expect(details.value).not.toContain("problemDetail");
    expect(details.value).not.toContain(SEED_HEX);
    expect(details.value).not.toContain("credential:test");
    expect(details.value).not.toContain("sig-abc=:secret:");
    expect(container.textContent).not.toContain(SEED_HEX);
  });

  it("clears stale probe results when credential inputs change", async () => {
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
    await waitFor(() => {
      expect(screen.getAllByText("Success (200)").length).toBeGreaterThan(0);
    });

    await user.type(screen.getByLabelText("Credential key id"), "-new");

    await waitFor(() => {
      expect(screen.getByText("No probe has run.")).toBeTruthy();
    });
    expect(screen.getByText("Not run")).toBeTruthy();
    expect(screen.queryByText("Success (200)")).toBeNull();
  });

  it("does not restore stale probe results that finish after a credential edit", async () => {
    const user = userEvent.setup();
    let resolveProbe: ((result: AuthProbeResult) => void) | undefined;
    const runProbe = vi.fn(
      async (): Promise<AuthProbeResult> =>
        new Promise((resolve) => {
          resolveProbe = resolve;
        })
    );
    render(
      <AuthDiagnostic
        runtimeConfig={RUNTIME_CONFIG}
        authPreviewPorts={{ runProbe }}
      />
    );

    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Run signed probe" }));
    await waitFor(() => {
      expect(screen.getAllByText("Running").length).toBeGreaterThan(0);
    });

    await user.type(screen.getByLabelText("Credential key id"), "-new");
    resolveProbe?.({
      status: "success",
      httpStatus: 200
    });

    await waitFor(() => {
      expect(screen.getByText("No probe has run.")).toBeTruthy();
    });
    expect(screen.getByText("Not run")).toBeTruthy();
    expect(screen.queryByText("Success (200)")).toBeNull();
  });

  it("does not restore stale probe errors that finish after a credential edit", async () => {
    const user = userEvent.setup();
    let rejectProbe: ((error: Error) => void) | undefined;
    const runProbe = vi.fn(
      async (): Promise<AuthProbeResult> =>
        new Promise((_resolve, reject) => {
          rejectProbe = reject;
        })
    );
    render(
      <AuthDiagnostic
        runtimeConfig={RUNTIME_CONFIG}
        authPreviewPorts={{ runProbe }}
      />
    );

    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Run signed probe" }));
    await waitFor(() => {
      expect(screen.getAllByText("Running").length).toBeGreaterThan(0);
    });

    await user.type(screen.getByLabelText("Credential key id"), "-new");
    rejectProbe?.(new Error("stale probe failed"));

    await waitFor(() => {
      expect(screen.getByText("No probe has run.")).toBeTruthy();
    });
    expect(screen.getByText("Not run")).toBeTruthy();
    expect(screen.queryByText("stale probe failed")).toBeNull();
  });

  it("shows auth failure and likely clock-skew probe states", async () => {
    const user = userEvent.setup();
    const probeResults: AuthProbeResult[] = [
      {
        status: "auth-failure",
        httpStatus: 401,
        problem: { status: 401, title: "Invalid signature" }
      },
      {
        status: "clock-skew",
        httpStatus: 401,
        problem: { status: 401, title: "Signature expired" }
      }
    ];
    const runProbe = vi.fn(
      async (_request: SignedAuthProbeRequest): Promise<AuthProbeResult> => {
        const result = probeResults.shift();
        if (result === undefined) {
          throw new Error("Unexpected probe call.");
        }
        return result;
      }
    );
    render(
      <AuthDiagnostic
        runtimeConfig={RUNTIME_CONFIG}
        authPreviewPorts={{ runProbe }}
      />
    );

    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Run signed probe" }));
    await waitFor(() => {
      expect(
        screen.getAllByText("Auth failure (401): Invalid signature").length
      ).toBeGreaterThan(0);
    });
    await user.click(screen.getByRole("button", { name: "Run signed probe" }));
    await waitFor(() => {
      expect(
        screen.getAllByText("Likely clock skew (401): Signature expired").length
      ).toBeGreaterThan(0);
    });
  });

  it("persists verbose logging only when the user enables it and logs redacted probe facts", async () => {
    const user = userEvent.setup();
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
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
    await waitFor(() => {
      expect(screen.getAllByText("Success (200)").length).toBeGreaterThan(0);
    });
    expect(log).not.toHaveBeenCalled();

    await user.click(screen.getByLabelText("Verbose console logging"));
    expect(window.localStorage.getItem(AUTH_STORAGE_KEYS.verboseLogging)).toBe("true");
    await user.click(screen.getByRole("button", { name: "Run signed probe" }));

    await waitFor(() => {
      expect(log).toHaveBeenCalledWith("[nmr-gui] auth-probe", {
        headers: {
          "Signature-Input": "[redacted]",
          Signature: "[redacted]"
        },
        status: 200
      });
    });
  });

  it("honors verbose logging opt-out before an in-flight probe completes", async () => {
    const user = userEvent.setup();
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    let resolveProbe: ((result: AuthProbeResult) => void) | undefined;
    const runProbe = vi.fn(
      async (): Promise<AuthProbeResult> =>
        new Promise((resolve) => {
          resolveProbe = resolve;
        })
    );
    render(
      <AuthDiagnostic
        runtimeConfig={RUNTIME_CONFIG}
        authPreviewPorts={{ runProbe }}
      />
    );

    await enterReadyCredential(user);
    await user.click(screen.getByLabelText("Verbose console logging"));
    await user.click(screen.getByRole("button", { name: "Run signed probe" }));
    await waitFor(() => {
      expect(screen.getAllByText("Running").length).toBeGreaterThan(0);
    });

    await user.click(screen.getByLabelText("Verbose console logging"));
    resolveProbe?.({
      status: "success",
      httpStatus: 200
    });

    await waitFor(() => {
      expect(screen.getAllByText("Success (200)").length).toBeGreaterThan(0);
    });
    expect(log).not.toHaveBeenCalled();
  });
});

async function enterReadyCredential(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText("Credential key id"), "credential:test");
  await user.type(screen.getByLabelText("Raw private seed"), SEED_HEX);
  await waitFor(() => {
    expect(screen.getByText("Ready")).toBeTruthy();
  });
}
