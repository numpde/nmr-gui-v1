// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  AuthProbeResult,
  SignedAuthProbeRequest
} from "../../../src/api/auth-probe";
import type {
  JobCreateResult
} from "../../../src/api/job-create";
import { createJobCreateOperationRef } from "../../../src/api/job-create-operation-ref";
import type {
  JobListItem,
  JobListResult,
  JobListSuccess,
  SignedJobListRequest
} from "../../../src/api/job-list";
import {
  buildRfc9421SigningMaterial,
  signRfc9421SigningMaterial
} from "../../../src/auth/rfc9421-signing";
import { readVerboseLogging } from "../../../src/diagnostics/verbose-preference-storage";
import { AuthDiagnostic } from "../../../src/features/auth-diagnostic/AuthDiagnostic";
import {
  importClientSigningJson as importClientSigningJsonImpl,
  type ImportedSigningCredential
} from "../../../src/auth/client-signing-credential";
import {
  CLIENT_SIGNING_CREDENTIAL_ID as CREDENTIAL_ID,
  CLIENT_SIGNING_JSON as CREDENTIAL_JSON,
  CLIENT_SIGNING_PRIVATE_KEY_PEM as PRIVATE_KEY_PEM
} from "../helpers/client-signing-credential";

vi.mock("../../../src/api/job-create-operation-ref", () => ({
  createJobCreateOperationRef: vi.fn()
}));

const RUNTIME_CONFIG = {
  nmrApiOrigin: "https://api.example.test"
};
const SPECIFICATION_SECRET = "specification-secret-value";

describe("AuthDiagnostic signing preview", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
    vi.mocked(createJobCreateOperationRef).mockReset();
    vi.mocked(createJobCreateOperationRef).mockReturnValue("operation:one");
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("shows local signing material without exposing imported JSON or PEM", async () => {
    const user = userEvent.setup();
    const { container } = render(<AuthDiagnostic runtimeConfig={RUNTIME_CONFIG} />);

    await enterReadyCredential(user);

    expect(screen.getAllByText(CREDENTIAL_ID).length).toBeGreaterThan(0);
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
    ).toBe("No signed request has run.");

    const nonInputText = Array.from(container.querySelectorAll("*"))
      .filter((element) => element.tagName !== "INPUT")
      .map((element) => element.textContent ?? "")
      .join("\n");
    expect(nonInputText).not.toContain(CREDENTIAL_JSON);
    expect(nonInputText).not.toContain(PRIVATE_KEY_PEM);
    for (const field of Array.from(
      container.querySelectorAll("textarea")
    ) as HTMLTextAreaElement[]) {
      expect(field.value).not.toContain(CREDENTIAL_JSON);
      expect(field.value).not.toContain(PRIVATE_KEY_PEM);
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

  it("imports a credential from a selected JSON file and resets the file input", async () => {
    const user = userEvent.setup();
    render(<AuthDiagnostic runtimeConfig={RUNTIME_CONFIG} />);
    const fileInput = screen.getByLabelText("API client-signing JSON") as HTMLInputElement;
    const file = new File([CREDENTIAL_JSON], "api-client-signing.json", {
      type: "application/json"
    });

    await user.upload(fileInput, file);

    await waitFor(() => {
      expect(screen.getAllByText(CREDENTIAL_ID).length).toBeGreaterThan(0);
    });
    expect(fileInput.files).toHaveLength(0);
  });

  it("offers a usable cancel while an initial file read is pending", async () => {
    const user = userEvent.setup();
    const abortSpy = vi.fn();
    let pendingReader: PendingFileReader | undefined;
    const importClientSigningJson = vi.fn(importClientSigningJsonImpl);
    class PendingFileReader {
      result: string | null = null;
      error: DOMException | null = null;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onabort: (() => void) | null = null;

      constructor() {
        pendingReader = this;
      }

      readAsText() {}

      abort() {
        abortSpy();
        this.onabort?.();
      }
    }
    vi.stubGlobal("FileReader", PendingFileReader);
    render(
      <AuthDiagnostic
        runtimeConfig={RUNTIME_CONFIG}
        authPreviewPorts={{ importClientSigningJson }}
      />
    );

    const fileInput = screen.getByLabelText(
      "API client-signing JSON"
    ) as HTMLInputElement;
    await user.upload(
      fileInput,
      new File([CREDENTIAL_JSON], "pending.json", { type: "application/json" })
    );

    const cancel = screen.getByRole("button", { name: "Cancel" });
    expect((cancel as HTMLButtonElement).disabled).toBe(false);
    await user.click(cancel);

    expect(abortSpy).toHaveBeenCalledTimes(1);
    expect(fileInput.files).toHaveLength(0);
    pendingReader!.result = CREDENTIAL_JSON;
    pendingReader!.onload?.();
    await Promise.resolve();
    expect(importClientSigningJson).not.toHaveBeenCalled();
    expect(screen.queryByText(CREDENTIAL_ID)).toBeNull();
  });

  it("retains the loaded credential until replacement succeeds or is cancelled", async () => {
    const user = userEvent.setup();
    render(<AuthDiagnostic runtimeConfig={RUNTIME_CONFIG} />);
    await enterReadyCredential(user);

    await user.click(screen.getByRole("button", { name: "Replace" }));
    await user.click(screen.getByRole("button", { name: "Paste JSON" }));
    await user.type(screen.getByLabelText("Credential JSON"), "not-json");
    await user.click(screen.getByRole("button", { name: "Import pasted JSON" }));

    expect(screen.getByRole("alert").textContent).toContain("import failed");
    expect(screen.queryByLabelText("Credential JSON")).toBeNull();
    expect(screen.getAllByText(CREDENTIAL_ID).length).toBeGreaterThan(0);

    await user.click(screen.getByRole("button", { name: "Replace" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getAllByText(CREDENTIAL_ID).length).toBeGreaterThan(0);
  });

  it("rejects oversized padded ASCII without replacing the last accepted paste", async () => {
    const user = userEvent.setup();
    render(<AuthDiagnostic runtimeConfig={RUNTIME_CONFIG} />);
    await user.click(screen.getByRole("button", { name: "Paste JSON" }));
    const textarea = screen.getByLabelText("Credential JSON") as HTMLTextAreaElement;
    const accepted = `${CREDENTIAL_JSON}${" ".repeat(
      64 * 1024 - new TextEncoder().encode(CREDENTIAL_JSON).length
    )}`;
    const oversized = `${accepted} `;
    fireEvent.change(textarea, {
      target: { value: accepted }
    });
    fireEvent.change(textarea, {
      target: { value: oversized }
    });

    expect(screen.getByRole("alert").textContent).toBe(
      "Client-signing credential import failed. The document is invalid or exceeds the 64 KiB limit."
    );
    expect(textarea.value).toBe(accepted);
  });

  it("invalidates a pending import before rejecting an oversized file selection", async () => {
    const user = userEvent.setup();
    let resolveImport!: (credential: ImportedSigningCredential) => void;
    const importClientSigningJson = vi.fn(
      () =>
        new Promise<ImportedSigningCredential>((resolve) => {
          resolveImport = resolve;
        })
    );
    render(
      <AuthDiagnostic
        runtimeConfig={RUNTIME_CONFIG}
        authPreviewPorts={{ importClientSigningJson }}
      />
    );

    const fileInput = screen.getByLabelText(
      "API client-signing JSON"
    ) as HTMLInputElement;
    await user.upload(
      fileInput,
      new File(["pending"], "pending.json", { type: "application/json" })
    );
    await waitFor(() => {
      expect(importClientSigningJson).toHaveBeenCalledTimes(1);
    });

    fireEvent.change(fileInput, {
      target: {
        files: [
          new File(["x".repeat(64 * 1024 + 1)], "oversized.json", {
            type: "application/json"
          })
        ]
      }
    });
    resolveImport({} as ImportedSigningCredential);

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toBe(
        "Client-signing credential import failed. The document is invalid or exceeds the 64 KiB limit."
      );
    });
    expect(screen.queryByText("Credential loaded.")).toBeNull();
  });

  it("clears the probe preview while a replacement is still being prepared", async () => {
    const user = userEvent.setup();
    const buildSigningMaterial = buildSigningMaterialWithPendingPreviewRefresh();
    const signSigningMaterial = vi.fn(signRfc9421SigningMaterial);
    const runProbe = vi.fn(async (): Promise<AuthProbeResult> => ({
      status: "success",
      httpStatus: 200
    }));
    render(
      <AuthDiagnostic
        runtimeConfig={RUNTIME_CONFIG}
        authPreviewPorts={{ buildSigningMaterial, signSigningMaterial, runProbe }}
      />
    );

    await enterReadyCredential(user);
    await replaceCredential(user, false);
    expect(screen.getByText("Preparing")).toBeTruthy();
    expect(screen.getByText("Preparing signing preview.")).toBeTruthy();
    expect(
      screen.queryByText("https://api.example.test/v1/jobs/job:diagnostic-probe")
    ).toBeNull();
    expect(screen.queryByRole("button", { name: "Run signed probe" })).toBeNull();
    expect(buildSigningMaterial).toHaveBeenCalledTimes(2);
    expect(signSigningMaterial).not.toHaveBeenCalled();
    expect(runProbe).not.toHaveBeenCalled();
  });

  it("clears the job-list preview while a replacement is still being prepared", async () => {
    const user = userEvent.setup();
    const buildSigningMaterial = buildSigningMaterialWithPendingPreviewRefresh();
    const signSigningMaterial = vi.fn(signRfc9421SigningMaterial);
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [])
    }));
    render(
      <AuthDiagnostic
        runtimeConfig={RUNTIME_CONFIG}
        authPreviewPorts={{ buildSigningMaterial, signSigningMaterial, runJobList }}
      />
    );

    await enterReadyCredential(user);
    await user.type(jobListProjectRefInput(), "project:alpha");
    await replaceCredential(user, false);
    expect(screen.getByText("Preparing")).toBeTruthy();
    expect(
      screen.queryByText("https://api.example.test/v1/jobs/job:diagnostic-probe")
    ).toBeNull();
    expect(screen.queryByRole("button", { name: "List jobs" })).toBeNull();
    expect(buildSigningMaterial).toHaveBeenCalledTimes(2);
    expect(signSigningMaterial).not.toHaveBeenCalled();
    expect(runJobList).not.toHaveBeenCalled();
  });

  it("does not render a preview from the previous API origin", async () => {
    const user = userEvent.setup();
    const buildSigningMaterial = buildSigningMaterialWithPendingPreviewRefresh();
    const { rerender } = render(
      <AuthDiagnostic
        runtimeConfig={RUNTIME_CONFIG}
        authPreviewPorts={{ buildSigningMaterial }}
      />
    );

    await enterReadyCredential(user);
    expect(
      screen.getByText("https://api.example.test/v1/jobs/job:diagnostic-probe")
    ).toBeTruthy();

    rerender(
      <AuthDiagnostic
        runtimeConfig={{ nmrApiOrigin: "https://next-api.example.test" }}
        authPreviewPorts={{ buildSigningMaterial }}
      />
    );

    expect(screen.getByText("Preparing signing preview.")).toBeTruthy();
    expect(
      screen.queryByText("https://api.example.test/v1/jobs/job:diagnostic-probe")
    ).toBeNull();
    expect(screen.queryByRole("button", { name: "Run signed probe" })).toBeNull();
  });

  it("shows an explicit HTTPS-required state for local HTTP API origins", async () => {
    const user = userEvent.setup();
    render(<AuthDiagnostic runtimeConfig={{ nmrApiOrigin: "http://127.0.0.1:8000" }} />);

    await enterCredential(user);

    await waitFor(() => {
      expect(screen.getByText("Signed requests require an HTTPS API origin.")).toBeTruthy();
    });
  });

  it("shows a safe import error without echoing importer exceptions", async () => {
    const user = userEvent.setup();
    render(
      <AuthDiagnostic
        runtimeConfig={RUNTIME_CONFIG}
        authPreviewPorts={{
          importClientSigningJson: async () => {
            throw new Error("private PEM and CryptoKey details must stay hidden");
          }
        }}
      />
    );

    await user.click(screen.getByRole("button", { name: "Paste JSON" }));
    await user.type(screen.getByLabelText("Credential JSON"), "secret PEM text");
    await user.click(screen.getByRole("button", { name: "Import pasted JSON" }));

    await waitFor(() => {
      expect(
        screen.getByText(
          "Client-signing credential import failed. The document could not be imported."
        )
      ).toBeTruthy();
    });
    expect(screen.getByRole("alert").textContent).not.toContain("secret PEM text");
    await user.click(screen.getByRole("button", { name: "Paste JSON" }));
    expect((screen.getByLabelText("Credential JSON") as HTMLTextAreaElement).value).toBe("");
  });

  it("cancels a pending import and ignores its eventual result", async () => {
    const user = userEvent.setup();
    let resolveImport!: (credential: ImportedSigningCredential) => void;
    const pendingImport = new Promise<ImportedSigningCredential>((resolve) => {
      resolveImport = resolve;
    });
    const importClientSigningJson = vi.fn(() => pendingImport);
    render(
      <AuthDiagnostic
        runtimeConfig={RUNTIME_CONFIG}
        authPreviewPorts={{ importClientSigningJson }}
      />
    );

    await user.click(screen.getByRole("button", { name: "Paste JSON" }));
    await user.type(screen.getByLabelText("Credential JSON"), "pending");
    await user.click(screen.getByRole("button", { name: "Import pasted JSON" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    resolveImport({} as ImportedSigningCredential);
    await waitFor(() => {
      expect(screen.queryByText("Credential loaded.")).toBeNull();
    });
    expect(screen.getByLabelText("API client-signing JSON")).toBeTruthy();
  });

  it("ignores a pending import completion after unmount", async () => {
    const user = userEvent.setup();
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    let resolveImport!: (credential: ImportedSigningCredential) => void;
    const importClientSigningJson = vi.fn(
      () =>
        new Promise<ImportedSigningCredential>((resolve) => {
          resolveImport = resolve;
        })
    );
    const { unmount } = render(
      <AuthDiagnostic
        runtimeConfig={RUNTIME_CONFIG}
        authPreviewPorts={{ importClientSigningJson }}
      />
    );

    await user.click(screen.getByRole("button", { name: "Paste JSON" }));
    await user.type(screen.getByLabelText("Credential JSON"), "pending");
    await user.click(screen.getByRole("button", { name: "Import pasted JSON" }));
    await waitFor(() => {
      expect(importClientSigningJson).toHaveBeenCalledTimes(1);
    });

    unmount();
    resolveImport({} as ImportedSigningCredential);
    await Promise.resolve();

    expect(error).not.toHaveBeenCalled();
  });

  it("runs the signed probe and keeps developer details redacted", async () => {
    const user = userEvent.setup();
    const runProbe = vi.fn(async (): Promise<AuthProbeResult> => ({
      status: "reached-absent-job",
      httpStatus: 404,
      problem: {
        status: 404,
        title: `Job not found ${CREDENTIAL_ID} sig-abc=:secret:`,
        detail: "echoed Signature sig-abc=:secret:"
      }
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
      }),
      signal: expect.any(AbortSignal)
    });

    const details = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    expect(details.value).toContain('"responseStatus": 404');
    expect(details.value).toContain('"problemTitle": "Job not found [redacted]');
    expect(details.value).toContain('"Signature-Input": "[redacted]"');
    expect(details.value).toContain('"Signature": "[redacted]"');
    expect(details.value).not.toContain("problemDetail");
    expect(details.value).not.toContain(CREDENTIAL_ID);
    expect(details.value).not.toContain("sig-abc=:secret:");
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

    await replaceCredential(user);

    await waitFor(() => {
      expect(screen.getByText("No signed request has run.")).toBeTruthy();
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

    await replaceCredential(user);
    resolveProbe?.({
      status: "success",
      httpStatus: 200
    });

    await waitFor(() => {
      expect(screen.getByText("No signed request has run.")).toBeTruthy();
    });
    expect(screen.getByText("Not run")).toBeTruthy();
    expect(screen.queryByText("Success (200)")).toBeNull();
  });

  it("does not restore stale probe errors that finish after a credential edit", async () => {
    const user = userEvent.setup();
    let rejectProbe: ((error: Error) => void) | undefined;
    let probeSignal: AbortSignal | undefined;
    const runProbe = vi.fn(
      async (request: SignedAuthProbeRequest): Promise<AuthProbeResult> => {
        probeSignal = request.signal;
        return new Promise((_resolve, reject) => {
          rejectProbe = reject;
        })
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
      expect(screen.getAllByText("Running").length).toBeGreaterThan(0);
    });

    await replaceCredential(user);
    expect(probeSignal?.aborted).toBe(true);
    rejectProbe?.(new Error("stale probe failed"));

    await waitFor(() => {
      expect(screen.getByText("No signed request has run.")).toBeTruthy();
    });
    expect(screen.getByText("Not run")).toBeTruthy();
    expect(screen.queryByText("stale probe failed")).toBeNull();
  });

  it("keeps successful probe result and developer details when project_ref changes", async () => {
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
    const details = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    expect(details.value).toContain('"owner": "probe"');
    expect(details.value).toContain('"responseStatus": 200');

    await user.type(jobListProjectRefInput(), "project:alpha");

    await waitFor(() => {
      expect(screen.getAllByText("Success (200)").length).toBeGreaterThan(0);
    });
    expect(details.value).toContain('"owner": "probe"');
    expect(details.value).toContain('"responseStatus": 200');
    expect(screen.queryByText("Not run")).toBeNull();
  });

  it("allows an in-flight probe to complete after project_ref changes", async () => {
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

    await user.type(jobListProjectRefInput(), "project:alpha");
    resolveProbe?.({
      status: "success",
      httpStatus: 200
    });

    await waitFor(() => {
      expect(screen.getAllByText("Success (200)").length).toBeGreaterThan(0);
    });
    expect(
      (screen.getByLabelText("Request and response details") as HTMLTextAreaElement)
        .value
    ).toContain('"owner": "probe"');
  });

  it("keeps newer job-list developer details when an older probe finishes later", async () => {
    const user = userEvent.setup();
    let resolveProbe: ((result: AuthProbeResult) => void) | undefined;
    const runProbe = vi.fn(
      async (): Promise<AuthProbeResult> =>
        new Promise((resolve) => {
          resolveProbe = resolve;
        })
    );
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [])
    }));
    render(
      <AuthDiagnostic
        runtimeConfig={RUNTIME_CONFIG}
        authPreviewPorts={{ runProbe, runJobList }}
      />
    );

    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Run signed probe" }));
    await waitFor(() => {
      expect(runProbe).toHaveBeenCalledTimes(1);
    });

    await user.type(jobListProjectRefInput(), "project:alpha");
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await waitFor(() => {
      expect(screen.getByText("First page (200): 0 jobs")).toBeTruthy();
    });
    const details = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    expect(details.value).toContain('"owner": "job-list"');

    resolveProbe?.({
      status: "success",
      httpStatus: 200
    });

    await waitFor(() => {
      expect(screen.getAllByText("Success (200)").length).toBeGreaterThan(0);
    });
    expect(details.value).toContain('"owner": "job-list"');
    expect(details.value).toContain("project_ref=%5Bredacted%5D");
    expect(details.value).not.toContain("project%3Aalpha");
  });

  it("keeps newer probe developer details when an older job-list finishes later", async () => {
    const user = userEvent.setup();
    let resolveJobList: ((result: JobListResult) => void) | undefined;
    const runJobList = vi.fn(
      async (): Promise<JobListResult> =>
        new Promise((resolve) => {
          resolveJobList = resolve;
        })
    );
    const runProbe = vi.fn(async (): Promise<AuthProbeResult> => ({
      status: "success",
      httpStatus: 200
    }));
    render(
      <AuthDiagnostic
        runtimeConfig={RUNTIME_CONFIG}
        authPreviewPorts={{ runJobList, runProbe }}
      />
    );

    await enterReadyCredential(user);
    await user.type(jobListProjectRefInput(), "project:alpha");
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await waitFor(() => {
      expect(runJobList).toHaveBeenCalledTimes(1);
    });

    await user.click(screen.getByRole("button", { name: "Run signed probe" }));
    await waitFor(() => {
      expect(screen.getAllByText("Success (200)").length).toBeGreaterThan(0);
    });
    const details = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    expect(details.value).toContain('"owner": "probe"');

    resolveJobList?.({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [])
    });

    await waitFor(() => {
      expect(screen.getByText("First page (200): 0 jobs")).toBeTruthy();
    });
    expect(details.value).toContain('"owner": "probe"');
    expect(details.value).toContain("/v1/jobs/job:diagnostic-probe");
  });

  it("clears previous developer details when the current job-list fails before request details exist", async () => {
    const user = userEvent.setup();
    const runProbe = vi.fn(async (): Promise<AuthProbeResult> => ({
      status: "success",
      httpStatus: 200
    }));
    const buildJobListUrl = vi.fn(() => {
      throw new Error("Project reference is required for the job-list query.");
    });
    render(
      <AuthDiagnostic
        runtimeConfig={RUNTIME_CONFIG}
        authPreviewPorts={{ runProbe, buildJobListUrl }}
      />
    );

    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Run signed probe" }));
    await waitFor(() => {
      expect(screen.getAllByText("Success (200)").length).toBeGreaterThan(0);
    });
    expect(
      (screen.getByLabelText("Request and response details") as HTMLTextAreaElement)
        .value
    ).toContain('"owner": "probe"');

    await user.click(screen.getByRole("button", { name: "List jobs" }));

    await waitFor(() => {
      expect(
        screen.getByText("Project reference is required for the job-list query.")
      ).toBeTruthy();
    });
    expect(
      (screen.getByLabelText("Request and response details") as HTMLTextAreaElement)
        .value
    ).toBe("No signed request has run.");
  });

  it("shows route-reached, auth failure, and likely clock-skew probe states", async () => {
    const user = userEvent.setup();
    const probeResults: AuthProbeResult[] = [
      {
        status: "reached-protected-route",
        httpStatus: 403,
        problem: {
          status: 403,
          title: "Authorization denied",
          type: "urn:nmr-api:problem:authorization-denied"
        }
      },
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
      expect(screen.getAllByText("Signed route reached (403)").length).toBeGreaterThan(
        0
      );
    });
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
    expect(readVerboseLogging()).toBe(true);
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

  it("signs and runs a job list request for the entered project_ref", async () => {
    const user = userEvent.setup();
    const buildJobListUrl = vi.fn(
      (_apiClient, query: { projectRef: string }) =>
        `https://api.example.test/v1/jobs?project_ref=${encodeURIComponent(query.projectRef)}`
    );
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [])
    }));
    render(
      <AuthDiagnostic
        runtimeConfig={RUNTIME_CONFIG}
        authPreviewPorts={{ buildJobListUrl, runJobList }}
      />
    );

    await enterReadyCredential(user);
    await user.type(jobListProjectRefInput(), "project:alpha");
    await user.click(screen.getByRole("button", { name: "List jobs" }));

    await waitFor(() => {
      expect(runJobList).toHaveBeenCalledTimes(1);
    });
    expect(buildJobListUrl).toHaveBeenCalledWith(expect.anything(), {
      projectRef: "project:alpha",
      limit: 10
    });
    expect(runJobList).toHaveBeenCalledWith(
      {
        method: "GET",
        url: "https://api.example.test/v1/jobs?project_ref=project%3Aalpha",
        headers: expect.objectContaining({
          "Signature-Input": expect.stringContaining("sig-abc="),
          Signature: expect.stringContaining("sig-abc=:")
        }),
        signal: expect.any(AbortSignal)
      },
      "project:alpha"
    );
  });

  it("renders successful job list jobs as a bounded first-page diagnostic", async () => {
    const user = userEvent.setup();
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [
        {
          actorRef: "actor:one",
          analysisKindRef: "analysis:hnmr",
          createdAt: "2026-07-09T10:11:12Z",
          jobRef: "job:one",
          operationRef: "operation:one",
          projectRef: "project:alpha",
          requestFingerprint: FINGERPRINT,
          specificationFingerprint: FINGERPRINT,
          state: "submitted"
        }
      ], "next_page")
    }));
    render(
      <AuthDiagnostic
        runtimeConfig={RUNTIME_CONFIG}
        authPreviewPorts={{ runJobList }}
      />
    );

    await enterReadyCredential(user);
    await user.type(jobListProjectRefInput(), "project:alpha");
    await user.click(screen.getByRole("button", { name: "List jobs" }));

    await waitFor(() => {
      expect(screen.getByText("First page (200): 1 jobs")).toBeTruthy();
    });
    expect(screen.getByText("job:one")).toBeTruthy();
    expect(
      screen.getByText("submitted | 2026-07-09T10:11:12Z | analysis:hnmr")
    ).toBeTruthy();
    expect(screen.getByText("More jobs available.")).toBeTruthy();
    expect(screen.queryByText("Next cursor: next_page")).toBeNull();
  });

  it("clears stale job list results when project_ref or credential inputs change", async () => {
    const user = userEvent.setup();
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [])
    }));
    render(
      <AuthDiagnostic
        runtimeConfig={RUNTIME_CONFIG}
        authPreviewPorts={{ runJobList }}
      />
    );

    await enterReadyCredential(user);
    await user.type(jobListProjectRefInput(), "project:alpha");
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await waitFor(() => {
      expect(screen.getByText("First page (200): 0 jobs")).toBeTruthy();
    });

    await user.type(jobListProjectRefInput(), "-next");
    await waitFor(() => {
      expect(screen.getByText("Job list not run.")).toBeTruthy();
    });
    expect(screen.queryByText("First page (200): 0 jobs")).toBeNull();

    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await waitFor(() => {
      expect(screen.getByText("First page (200): 0 jobs")).toBeTruthy();
    });
    await replaceCredential(user);
    await waitFor(() => {
      expect(screen.getByText("Job list not run.")).toBeTruthy();
    });
    expect(screen.queryByText("First page (200): 0 jobs")).toBeNull();
  });

  it("aborts job-list synchronously on project_ref edits and suppresses stale errors and logs", async () => {
    const user = userEvent.setup();
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    let rejectJobList: ((error: Error) => void) | undefined;
    let jobListSignal: AbortSignal | undefined;
    const runJobList = vi.fn(
      async (request: SignedJobListRequest): Promise<JobListResult> => {
        jobListSignal = request.signal;
        return new Promise((_resolve, reject) => {
          rejectJobList = reject;
        });
      }
    );
    render(
      <AuthDiagnostic
        runtimeConfig={RUNTIME_CONFIG}
        authPreviewPorts={{ runJobList }}
      />
    );

    await enterReadyCredential(user);
    await user.type(jobListProjectRefInput(), "project:alpha");
    await user.click(screen.getByLabelText("Verbose console logging"));
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await waitFor(() => {
      expect(runJobList).toHaveBeenCalledTimes(1);
    });

    fireEvent.change(jobListProjectRefInput(), {
      target: { value: "project:next" }
    });
    expect(jobListSignal?.aborted).toBe(true);
    rejectJobList?.(new Error("stale job-list failed"));

    await waitFor(() => {
      expect(screen.getByText("Job list not run.")).toBeTruthy();
    });
    expect(screen.queryByText("stale job-list failed")).toBeNull();
    expect(log).not.toHaveBeenCalled();
  });

  it("keeps job list developer details free of credential and signature leaks", async () => {
    const user = userEvent.setup();
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "auth-failure",
      httpStatus: 401,
      problem: {
        status: 401,
        title: `Denied ${CREDENTIAL_ID} project:alpha* project%3Aalpha%2A sig-abc=:secret:`,
        detail: "echoed Signature sig-abc=:secret:"
      }
    }));
    render(
      <AuthDiagnostic
        runtimeConfig={RUNTIME_CONFIG}
        authPreviewPorts={{ runJobList }}
      />
    );

    await enterReadyCredential(user);
    await user.type(jobListProjectRefInput(), "project:alpha*");
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await waitFor(() => {
      expect(
        screen.getByText(
          "Auth failure (401): Denied [redacted] [redacted] [redacted] [redacted]"
        )
      ).toBeTruthy();
    });

    const details = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    expect(details.value).toContain('"Signature-Input": "[redacted]"');
    expect(details.value).toContain('"Signature": "[redacted]"');
    expect(details.value).toContain(
      '"problemTitle": "Denied [redacted] [redacted] [redacted] [redacted]"'
    );
    expect(details.value).toContain("project_ref=%5Bredacted%5D");
    expect(details.value).not.toContain(CREDENTIAL_ID);
    expect(details.value).not.toContain("project:alpha*");
    expect(details.value).not.toContain("project%3Aalpha%2A");
    expect(details.value).not.toContain("sig-abc=:secret:");
  });

  it("logs redacted job-list verbose facts with label and status", async () => {
    const user = userEvent.setup();
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [])
    }));
    render(
      <AuthDiagnostic
        runtimeConfig={RUNTIME_CONFIG}
        authPreviewPorts={{ runJobList }}
      />
    );

    await enterReadyCredential(user);
    await user.click(screen.getByLabelText("Verbose console logging"));
    await user.type(jobListProjectRefInput(), "project:alpha");
    await user.click(screen.getByRole("button", { name: "List jobs" }));

    await waitFor(() => {
      expect(log).toHaveBeenCalledWith("[nmr-gui] job-list", {
        headers: {
          "Signature-Input": "[redacted]",
          Signature: "[redacted]"
        },
        status: 200
      });
    });
  });

  it("signs and runs a job-create request with body-bearing signing material", async () => {
    const user = userEvent.setup();
    const buildSigningMaterial = vi.fn(buildRfc9421SigningMaterial);
    const signSigningMaterial = vi.fn(signRfc9421SigningMaterial);
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "success",
      httpStatus: 201,
      response: validJobCreateResponse()
    }));
    render(
      <AuthDiagnostic
        runtimeConfig={RUNTIME_CONFIG}
        authPreviewPorts={{
          buildSigningMaterial,
          signSigningMaterial,
          runJobCreate
        }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Create job" }));

    await waitFor(() => {
      expect(runJobCreate).toHaveBeenCalledTimes(1);
    });
    const createSigningInput = buildSigningMaterial.mock.calls.find(
      ([input]) => input.method === "POST"
    )?.[0];
    expect(createSigningInput).toMatchObject({
      method: "POST",
      url: "https://api.example.test/v1/jobs",
      credentialId: "credential:nmr-dev-ed25519",
      contentType: "application/json",
      body: JSON.stringify({
        job_ref: "job:one",
        operation_ref: "operation:one",
        project_ref: "project:alpha",
        analysis_kind_ref: "analysis:nmr",
        specification: { charge: 0, basis: "sto-3g" }
      })
    });
    const createSigningMaterial = signSigningMaterial.mock.calls.find(
      ([, material]) => material.method === "POST"
    )?.[1];
    expect(createSigningMaterial?.coveredComponents).toEqual([
      "@method",
      "@authority",
      "@path",
      "@query",
      "content-type",
      "content-digest"
    ]);
    expect(runJobCreate).toHaveBeenCalledWith(
      {
        method: "POST",
        url: "https://api.example.test/v1/jobs",
        headers: expect.objectContaining({
          "Content-Type": "application/json",
          "Content-Digest": expect.stringMatching(/^sha-256=:/),
          "Signature-Input": expect.stringMatching(
            /content-type.*content-digest/
          ),
          Signature: expect.stringContaining("sig-abc=:")
        }),
        body: JSON.stringify({
          job_ref: "job:one",
          operation_ref: "operation:one",
          project_ref: "project:alpha",
          analysis_kind_ref: "analysis:nmr",
          specification: { charge: 0, basis: "sto-3g" }
        }),
        signal: expect.any(AbortSignal)
      },
      {
        jobRef: "job:one",
        operationRef: "operation:one",
        projectRef: "project:alpha",
        analysisKindRef: "analysis:nmr"
      }
    );
  });

  it("rejects a signed job-create body mismatch before transport", async () => {
    const user = userEvent.setup();
    const signedBody = "{\"signed\":\"body-b\"}";
    let bodyReads = 0;
    const signSigningMaterial = vi.fn(
      async (
        credential: ImportedSigningCredential,
        material: Awaited<ReturnType<typeof buildRfc9421SigningMaterial>>
      ) => {
        const signed = await signRfc9421SigningMaterial(credential, material);
        return {
          ...signed,
          get body() {
            bodyReads += 1;
            return signedBody;
          }
        };
      }
    );
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "success",
      httpStatus: 201,
      response: validJobCreateResponse()
    }));
    render(
      <AuthDiagnostic
        runtimeConfig={RUNTIME_CONFIG}
        authPreviewPorts={{ signSigningMaterial, runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Create job" }));

    await waitFor(() => {
      expect(screen.getByText("Job create could not be signed.")).toBeTruthy();
    });
    expect(bodyReads).toBe(1);
    expect(runJobCreate).not.toHaveBeenCalled();
  });

  it("rejects a POST signing result without a string body before transport", async () => {
    const user = userEvent.setup();
    const signSigningMaterial = vi.fn(
      async (
        credential: ImportedSigningCredential,
        material: Awaited<ReturnType<typeof buildRfc9421SigningMaterial>>
      ) => {
        const signed = await signRfc9421SigningMaterial(credential, material);
        const { body: _body, ...signedWithoutBody } = signed;
        return signedWithoutBody;
      }
    );
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "success",
      httpStatus: 201,
      response: validJobCreateResponse()
    }));
    render(
      <AuthDiagnostic
        runtimeConfig={RUNTIME_CONFIG}
        authPreviewPorts={{ signSigningMaterial, runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Create job" }));

    await waitFor(() => {
      expect(screen.getByText("Job create could not be signed.")).toBeTruthy();
    });
    expect(runJobCreate).not.toHaveBeenCalled();
  });

  it("blocks invalid job-create specification JSON before signing", async () => {
    const user = userEvent.setup();
    const signSigningMaterial = vi.fn(signRfc9421SigningMaterial);
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "success",
      httpStatus: 201,
      response: validJobCreateResponse()
    }));
    render(
      <AuthDiagnostic
        runtimeConfig={RUNTIME_CONFIG}
        authPreviewPorts={{ signSigningMaterial, runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateForm(user, "{not-json");
    await user.click(screen.getByRole("button", { name: "Create job" }));

    await waitFor(() => {
      expect(
        screen.getByText("Job-create specification must be valid JSON.")
      ).toBeTruthy();
    });
    expect(signSigningMaterial).not.toHaveBeenCalled();
    expect(runJobCreate).not.toHaveBeenCalled();
  });

  it("blocks non-integer job-create specification numbers before signing", async () => {
    const user = userEvent.setup();
    const signSigningMaterial = vi.fn(signRfc9421SigningMaterial);
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "success",
      httpStatus: 201,
      response: validJobCreateResponse()
    }));
    render(
      <AuthDiagnostic
        runtimeConfig={RUNTIME_CONFIG}
        authPreviewPorts={{ signSigningMaterial, runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateForm(user, "{\"fractional\": 1.5}");
    await user.click(screen.getByRole("button", { name: "Create job" }));

    await waitFor(() => {
      expect(
        screen.getByText("Job-create specification must be a JSON integer tree.")
      ).toBeTruthy();
    });
    expect(signSigningMaterial).not.toHaveBeenCalled();
    expect(runJobCreate).not.toHaveBeenCalled();
  });

  it.each([
    ["job_ref", "Job-create job_ref must be public non-empty text."],
    ["project_ref", "Job-create project_ref must be public non-empty text."],
    [
      "analysis_kind_ref",
      "Job-create analysis_kind_ref must be public non-empty text."
    ]
  ])("surfaces the contract validation error for %s", async (label, message) => {
    const user = userEvent.setup();
    render(<AuthDiagnostic runtimeConfig={RUNTIME_CONFIG} />);

    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    fireEvent.change(getCreateJobSection().getByLabelText(label), {
      target: { value: "" }
    });
    await user.click(screen.getByRole("button", { name: "Create job" }));

    await waitFor(() => {
      expect(screen.getByText(message)).toBeTruthy();
    });
  });

  it("surfaces the contract body-budget error without exposing an implementation error", async () => {
    const user = userEvent.setup();
    render(<AuthDiagnostic runtimeConfig={RUNTIME_CONFIG} />);

    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    fireEvent.change(screen.getByLabelText("specification JSON"), {
      target: { value: JSON.stringify({ payload: "x".repeat(65536) }) }
    });
    await user.click(screen.getByRole("button", { name: "Create job" }));

    await waitFor(() => {
      expect(
        screen.getByText("Job-create body exceeds the API contract body budget.")
      ).toBeTruthy();
    });
  });

  it("generates a stable operation_ref and replaces it only on request", async () => {
    const user = userEvent.setup();
    vi.mocked(createJobCreateOperationRef)
      .mockReturnValueOnce("operation:one")
      .mockReturnValueOnce("operation:two");
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "network-error",
      message: "request failed"
    }));
    render(
      <AuthDiagnostic
        runtimeConfig={RUNTIME_CONFIG}
        authPreviewPorts={{ runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    const operationRef = screen.getByLabelText("operation_ref") as HTMLInputElement;
    expect(operationRef.readOnly).toBe(true);
    expect(operationRef.value).toBe("operation:one");
    const initialOperationRef = operationRef.value;

    await user.type(screen.getByLabelText("job_ref"), "job:one");
    await user.type(
      getCreateJobSection().getByLabelText("project_ref"),
      "project:alpha"
    );
    await user.type(screen.getByLabelText("analysis_kind_ref"), "analysis:nmr");
    await user.click(screen.getByRole("button", { name: "Create job" }));
    await waitFor(() => {
      expect(runJobCreate).toHaveBeenCalledOnce();
    });
    expect(operationRef.value).toBe(initialOperationRef);

    await user.click(screen.getByRole("button", { name: "New operation" }));
    expect(operationRef.value).toBe("operation:two");
  });

  it("shows successful job-create responses without exposing request data", async () => {
    const user = userEvent.setup();
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "success",
      httpStatus: 201,
      response: validJobCreateResponse()
    }));
    render(
      <AuthDiagnostic
        runtimeConfig={RUNTIME_CONFIG}
        authPreviewPorts={{ runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Create job" }));

    await waitFor(() => {
      expect(screen.getByText("Created (201): job:one")).toBeTruthy();
    });
    expect(screen.getByText("sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb")).toBeTruthy();
    const details = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    expect(details.value).toContain('"owner": "job-create"');
    expect(details.value).toContain('"Content-Type": "application/json"');
    expect(details.value).toContain('"Content-Digest": "[redacted]"');
    expect(details.value).not.toContain("specification");
    expect(details.value).not.toContain("charge");
  });

  it("logs redacted job-create verbose facts without the request body", async () => {
    const user = userEvent.setup();
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "success",
      httpStatus: 201,
      response: validJobCreateResponse()
    }));
    render(
      <AuthDiagnostic
        runtimeConfig={RUNTIME_CONFIG}
        authPreviewPorts={{ runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    await user.click(screen.getByLabelText("Verbose console logging"));
    await enterJobCreateForm(user, JSON.stringify({ secret: SPECIFICATION_SECRET }));
    await user.click(screen.getByRole("button", { name: "Create job" }));

    await waitFor(() => {
      expect(log).toHaveBeenCalledWith("[nmr-gui] job-create", {
        headers: {
          "Content-Type": "application/json",
          "Content-Digest": "[redacted]",
          "Signature-Input": "[redacted]",
          Signature: "[redacted]"
        },
        status: 201
      });
    });
    const loggedPayload = JSON.stringify(log.mock.calls);
    expect(loggedPayload).not.toContain(SPECIFICATION_SECRET);
    expect(loggedPayload).not.toContain("specification");
  });

  it("redacts echoed job-create body, specification, and form identifiers from problem states", async () => {
    const user = userEvent.setup();
    const specificationJson =
      "{\n  \"secret\": \"spec-secret\",\n  \"nested\": [\"leaf-secret\"],\n  \"charge\": 0\n}";
    const serializedBody = JSON.stringify({
      job_ref: "job:one",
      operation_ref: "operation:one",
      project_ref: "project:alpha",
      analysis_kind_ref: "analysis:nmr",
      specification: { secret: "spec-secret", nested: ["leaf-secret"], charge: 0 }
    });
    const serializedSpecification = JSON.stringify({
      secret: "spec-secret",
      nested: ["leaf-secret"],
      charge: 0
    });
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "auth-failure",
      httpStatus: 401,
      problem: {
        status: 401,
        title: [
          "Denied",
          serializedBody,
          specificationJson,
          serializedSpecification,
          "leaf-secret",
          "job:one",
          "operation:one",
          "project:alpha",
          "analysis:nmr"
        ].join(" | "),
        detail: "detail is not rendered"
      }
    }));
    render(
      <AuthDiagnostic
        runtimeConfig={RUNTIME_CONFIG}
        authPreviewPorts={{ runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateForm(user, specificationJson);
    await user.click(screen.getByRole("button", { name: "Create job" }));

    await waitFor(() => {
      expect(
        screen.getByText(
          "Auth failure (401): Denied | [redacted] | [redacted] | [redacted] | [redacted] | [redacted] | [redacted] | [redacted] | [redacted]"
        )
      ).toBeTruthy();
    });
    const details = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    expect(details.value).toContain(
      '"problemTitle": "Denied | [redacted] | [redacted] | [redacted] | [redacted] | [redacted] | [redacted] | [redacted] | [redacted]"'
    );
    for (const leaked of [
      serializedBody,
      specificationJson,
      serializedSpecification,
      "spec-secret",
      "leaf-secret",
      "job:one",
      "operation:one",
      "project:alpha",
      "analysis:nmr"
    ]) {
      expect(details.value).not.toContain(leaked);
    }
  });

  it("does not over-redact useful job-create problem titles for short common values", async () => {
    const user = userEvent.setup();
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "problem",
      httpStatus: 422,
      problem: {
        status: 422,
        title: "Invalid project id for job specification"
      }
    }));
    render(
      <AuthDiagnostic
        runtimeConfig={RUNTIME_CONFIG}
        authPreviewPorts={{ runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateFormWithValues(user, {
      jobRef: "job",
      projectRef: "id",
      analysisKindRef: "nmr",
      specificationJson: JSON.stringify({ note: "bad" })
    });
    await user.click(screen.getByRole("button", { name: "Create job" }));

    await waitFor(() => {
      expect(
        screen.getByText(
          "Problem (422): Invalid project id for job specification"
        )
      ).toBeTruthy();
    });
    expect(
      (screen.getByLabelText("Request and response details") as HTMLTextAreaElement)
        .value
    ).toContain(
      '"problemTitle": "Invalid project id for job specification"'
    );
  });

  it("does not restore an in-flight job-create result after a form edit", async () => {
    const user = userEvent.setup();
    let resolveJobCreate: ((result: JobCreateResult) => void) | undefined;
    let jobCreateSignal: AbortSignal | undefined;
    const runJobCreate = vi.fn(
      async (request: { signal: AbortSignal }): Promise<JobCreateResult> => {
        jobCreateSignal = request.signal;
        return new Promise((resolve) => {
          resolveJobCreate = resolve;
        })
      }
    );
    render(
      <AuthDiagnostic
        runtimeConfig={RUNTIME_CONFIG}
        authPreviewPorts={{ runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Create job" }));
    await waitFor(() => {
      expect(runJobCreate).toHaveBeenCalledTimes(1);
    });
    expect(
      (screen.getByLabelText("Request and response details") as HTMLTextAreaElement)
        .value
    ).toContain('"owner": "job-create"');

    await user.type(getCreateJobSection().getByLabelText("project_ref"), "-next");
    fireEvent.change(screen.getByLabelText("specification JSON"), {
      target: { value: "{\"charge\": 1}" }
    });
    expect(jobCreateSignal?.aborted).toBe(true);
    resolveJobCreate?.({
      status: "success",
      httpStatus: 201,
      response: validJobCreateResponse()
    });

    await waitFor(() => {
      expect(screen.getByText("No signed request has run.")).toBeTruthy();
    });
    expect(screen.getByText("Create not run")).toBeTruthy();
    expect(screen.queryByText("Created (201): job:one")).toBeNull();
    expect(screen.queryByText("Success (201)")).toBeNull();
  });

  it("aborts a pending job-create and suppresses its completion after unmount", async () => {
    const user = userEvent.setup();
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    let resolveJobCreate: ((result: JobCreateResult) => void) | undefined;
    let jobCreateSignal: AbortSignal | undefined;
    const runJobCreate = vi.fn(
      async (request: { signal: AbortSignal }): Promise<JobCreateResult> => {
        jobCreateSignal = request.signal;
        return new Promise((resolve) => {
          resolveJobCreate = resolve;
        });
      }
    );
    const { unmount } = render(
      <AuthDiagnostic
        runtimeConfig={RUNTIME_CONFIG}
        authPreviewPorts={{ runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    await user.click(screen.getByLabelText("Verbose console logging"));
    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Create job" }));
    await waitFor(() => {
      expect(runJobCreate).toHaveBeenCalledTimes(1);
    });

    unmount();
    expect(jobCreateSignal?.aborted).toBe(true);
    resolveJobCreate?.({
      status: "success",
      httpStatus: 201,
      response: validJobCreateResponse()
    });
    await Promise.resolve();
    expect(log).not.toHaveBeenCalled();
  });

  it("keeps create and list project_ref fields separate", async () => {
    const user = userEvent.setup();
    render(<AuthDiagnostic runtimeConfig={RUNTIME_CONFIG} />);

    await enterReadyCredential(user);
    const createProjectRef = getCreateJobSection().getByLabelText(
      "project_ref"
    ) as HTMLInputElement;
    const listProjectRef = jobListProjectRefInput();

    await user.type(createProjectRef, "project:create");
    expect(createProjectRef.value).toBe("project:create");
    expect(listProjectRef.value).toBe("");

    await user.type(listProjectRef, "project:list");
    expect(listProjectRef.value).toBe("project:list");
    expect(createProjectRef.value).toBe("project:create");
  });
});

function getCreateJobSection() {
  return within(screen.getByRole("region", { name: "Create job" }));
}

function jobListProjectRefInput(): HTMLInputElement {
  return within(screen.getByRole("region", { name: "Job list" })).getByLabelText(
    "project_ref"
  ) as HTMLInputElement;
}

async function enterReadyCredential(user: ReturnType<typeof userEvent.setup>) {
  await enterCredential(user);
  await waitFor(() => {
    expect(screen.getByText("Ready")).toBeTruthy();
  });
}

async function enterCredential(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Paste JSON" }));
  fireEvent.change(screen.getByLabelText("Credential JSON"), {
    target: { value: CREDENTIAL_JSON }
  });
  await user.click(screen.getByRole("button", { name: "Import pasted JSON" }));
  await waitFor(() => {
    expect(screen.getAllByText(CREDENTIAL_ID).length).toBeGreaterThan(0);
  });
}

async function replaceCredential(
  user: ReturnType<typeof userEvent.setup>,
  waitForReady = true
) {
  await user.click(screen.getByRole("button", { name: "Replace" }));
  await user.click(screen.getByRole("button", { name: "Paste JSON" }));
  fireEvent.change(screen.getByLabelText("Credential JSON"), {
    target: { value: CREDENTIAL_JSON }
  });
  await user.click(screen.getByRole("button", { name: "Import pasted JSON" }));
  if (waitForReady) {
    await waitFor(() => {
      expect(screen.getByText("Ready")).toBeTruthy();
    });
  }
}

async function enterJobCreateForm(
  user: ReturnType<typeof userEvent.setup>,
  specificationJson = JSON.stringify({ charge: 0, basis: "sto-3g" })
) {
  await enterJobCreateFormWithValues(user, {
    jobRef: "job:one",
    projectRef: "project:alpha",
    analysisKindRef: "analysis:nmr",
    specificationJson
  });
}

async function enterJobCreateFormWithValues(
  user: ReturnType<typeof userEvent.setup>,
  values: {
    jobRef: string;
    projectRef: string;
    analysisKindRef: string;
    specificationJson: string;
  }
) {
  await user.type(screen.getByLabelText("job_ref"), values.jobRef);
  await user.type(getCreateJobSection().getByLabelText("project_ref"), values.projectRef);
  await user.type(screen.getByLabelText("analysis_kind_ref"), values.analysisKindRef);
  const specification = screen.getByLabelText(
    "specification JSON"
  ) as HTMLTextAreaElement;
  fireEvent.change(specification, { target: { value: values.specificationJson } });
}

function buildSigningMaterialWithPendingPreviewRefresh() {
  let calls = 0;
  return vi.fn(
    async (
      input: Parameters<typeof buildRfc9421SigningMaterial>[0]
    ): ReturnType<typeof buildRfc9421SigningMaterial> => {
      calls += 1;
      if (calls === 2) {
        return new Promise(() => {});
      }
      return buildRfc9421SigningMaterial(input);
    }
  );
}

const FINGERPRINT = `sha256:${"a".repeat(64)}`;

function validJobListResponse(
  projectRef: string,
  jobs: JobListItem[],
  nextCursor: string | null = null
): JobListSuccess {
  return {
    schemaId: "nmr.job.list.response.v1" as const,
    projectRef,
    jobs,
    nextCursor
  };
}

function validJobCreateResponse(
  overrides: Partial<Extract<JobCreateResult, { status: "success" }>["response"]> = {}
): Extract<JobCreateResult, { status: "success" }>["response"] {
  return {
    schemaId: "nmr.job.create.response.v1",
    actorRef: "actor:one",
    analysisKindRef: "analysis:nmr",
    createdAt: "2026-07-09T12:00:00Z",
    jobRef: "job:one",
    operationRef: "operation:one",
    projectRef: "project:alpha",
    replayed: false,
    requestFingerprint: FINGERPRINT,
    specificationFingerprint: `sha256:${"b".repeat(64)}`,
    ...overrides
  };
}
