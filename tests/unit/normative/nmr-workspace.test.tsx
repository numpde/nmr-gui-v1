// @vitest-environment jsdom
import {
  Profiler,
  startTransition,
  useLayoutEffect,
  useState,
  type ProfilerOnRenderCallback
} from "react";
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

import {
  requireAnalysisKindRef
} from "../../../src/api/analysis-kind-ref";
import { requireAnalysisResultRef } from "../../../src/api/analysis-result-ref";
import type {
  AuthenticationVerificationResult,
  SignedAuthenticationVerificationRequest
} from "../../../src/api/authentication-verification";
import type {
  JobCreateResult,
  SignedJobCreateRequest
} from "../../../src/api/job-create";
import type {
  JobDescriptionUpdateResult,
  SignedJobDescriptionUpdateRequest
} from "../../../src/api/job-description-update";
import type {
  JobCancellationResult,
  SignedJobCancellationRequest
} from "../../../src/api/job-cancellation";
import { createJobCreateOperationRef } from "../../../src/api/job-create-operation-ref";
import { jobCreateFingerprints } from "../../../src/api/job-create-identity";
import {
  requireJobDescription
} from "../../../src/api/job-description";
import { requireJobRef } from "../../../src/api/job-ref";
import { requireOperationRef } from "../../../src/api/operation-ref";
import { requirePrincipalRef } from "../../../src/api/principal-ref";
import {
  requireJobCancellationOperationRef
} from "../../../src/api/job-cancellation-operation-ref";
import { requireProviderRef } from "../../../src/api/provider-ref";
import { requireSha256Fingerprint } from "../../../src/api/sha256-fingerprint";
import type {
  JobListItem,
  JobListResult,
  JobListSuccess,
  SignedJobListRequest
} from "../../../src/api/job-list";
import type {
  JobReadResult,
  SignedJobReadRequest
} from "../../../src/api/job-read";
import type { ProjectListResult } from "../../../src/api/project-list";
import {
  ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID,
  JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID,
  JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA_ID,
  JOB_CANCELLATION_RESPONSE_SCHEMA_ID,
  JOB_CREATE_RESPONSE_SCHEMA_ID,
  JOB_DESCRIPTION_UPDATE_RESPONSE_SCHEMA_ID,
  JOB_LIST_RESPONSE_SCHEMA_ID,
  JOB_READ_RESPONSE_SCHEMA_ID,
  parseJobSpecificationJson,
  PROJECT_LIST_RESPONSE_SCHEMA_ID
} from "../../../src/api/contract";
import type { AnalysisKindListResult } from "../../../src/api/analysis-kind-list";
import type { JobAnalysisResultListResult } from "../../../src/api/job-analysis-result-list";
import type { JobAnalysisResultReadResult } from "../../../src/api/job-analysis-result-read";
import {
  buildRfc9421SigningMaterial,
  type Rfc9421SignedRequest,
  signRfc9421SigningMaterial
} from "../../../src/auth/rfc9421-signing";
import { readVerboseLogging } from "../../../src/diagnostics/verbose-preference-storage";
import { DEVELOPER_REQUEST_HISTORY_LIMIT } from "../../../src/diagnostics/developer-request-ledger";
import { NmrWorkspace } from "../../../src/features/workspace/NmrWorkspace";
import {
  importClientSigningJson as importClientSigningJsonImpl,
  type ImportedSigningCredential
} from "../../../src/auth/client-signing-credential";
import {
  CLIENT_SIGNING_CREDENTIAL_ID as CREDENTIAL_ID,
  CLIENT_SIGNING_JSON as CREDENTIAL_JSON,
  CLIENT_SIGNING_PRIVATE_KEY_PEM as PRIVATE_KEY_PEM
} from "../helpers/client-signing-credential";
import {
  testAnalysisKindListCursor,
  testAnalysisResultListCursor,
  testJobListCursor,
  testProjectListCursor
} from "../helpers/list-cursor-token";
import type { JobListCursorToken } from "../../../src/api/list-cursor-token";
import { requireProjectRef } from "../../../src/api/project-ref";
import { RequestInputError } from "../../../src/api/request-input-error";

const testProjectRef = (value: string) =>
  requireProjectRef("test project", value);
const testOperationRef = (value: string) =>
  requireOperationRef("test operation", value);
const testPrincipalRef = (value: string) =>
  requirePrincipalRef("test principal", value);
const testJobCancellationOperationRef = (value: string) =>
  requireJobCancellationOperationRef("test cancellation operation", value);

const testAnalysisKindRef = (value: string) =>
  requireAnalysisKindRef("test analysis kind", value);
const testProviderRef = (value: string) =>
  requireProviderRef("test provider reference", value);
const testAnalysisResultRef = (hex: string) =>
  requireAnalysisResultRef(
    "test AnalysisResult reference",
    `analysis_result:sha256:${hex}`
  );
const testFingerprint = (hex: string) =>
  requireSha256Fingerprint("test fingerprint", `sha256:${hex}`);

const TEST_JOB_REFS = {
  first: requireJobRef("test Job reference", "job:first"),
  one: requireJobRef("test Job reference", "job:one")
};

vi.mock("../../../src/api/job-create-operation-ref", () => ({
  createJobCreateOperationRef: vi.fn()
}));

vi.mock("../../../src/api/project-list", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../src/api/project-list")>();
  return {
    ...actual,
    runProjectList: vi.fn(async (): Promise<ProjectListResult> => ({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: PROJECT_LIST_RESPONSE_SCHEMA_ID,
        projects: [
          { projectRef: testProjectRef("project:alpha") },
          { projectRef: testProjectRef("project:next") },
        ],
        nextCursor: null
      }
    }))
  };
});

vi.mock("../../../src/api/analysis-kind-list", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../src/api/analysis-kind-list")>();
  return {
    ...actual,
    runAnalysisKindList: vi.fn(async (request): Promise<AnalysisKindListResult> => ({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID,
        projectRef: requireProjectRef(
          "mock AnalysisKind project",
          new URL(request.signedRequest.url).searchParams.get("project_ref")
        ),
        analysisKinds: [
          { analysisKindRef: testAnalysisKindRef("nmr"), name: "NMR" },
          { analysisKindRef: testAnalysisKindRef("nmr_short"), name: "NMR short" }
        ],
        nextCursor: null
      }
    }))
  };
});

const RUNTIME_CONFIG = {
  nmrApiOrigin: "https://api.example.test"
};
const SPECIFICATION_SECRET = "specification-secret-value";

describe("NMR workspace credential and signed workflows", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
    vi.mocked(createJobCreateOperationRef).mockReset();
    vi.mocked(createJobCreateOperationRef).mockReturnValue(
      testOperationRef("operation:one")
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("shows credential identity without signing a request or exposing secrets", async () => {
    const user = userEvent.setup();
    const buildSigningMaterial = vi.fn<typeof buildRfc9421SigningMaterial>(buildRfc9421SigningMaterial);
    const { container } = render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ buildSigningMaterial }}
      />
    );

    await enterReadyCredential(user);

    expect(screen.getAllByText("principal:nmr-dev").length).toBeGreaterThan(0);
    expect(screen.getByText("oFCDfYUHBYLM9zlLCYiEfMMSy4glm4lImfbyOc8XkaU")).toBeTruthy();
    expect(buildSigningMaterial).not.toHaveBeenCalled();
    expect(
      (screen.getByLabelText("Request and response details") as HTMLTextAreaElement)
        .value
    ).toBe("The current action has not produced signed request details.");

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

  it("does not create a signature until the user verifies authentication", async () => {
    const user = userEvent.setup();
    const signSigningMaterial = vi.fn<typeof signRfc9421SigningMaterial>(signRfc9421SigningMaterial);
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ signSigningMaterial }}
      />
    );

    await enterReadyCredential(user);
    expect(signSigningMaterial).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Verify API authentication" }));
    await waitFor(() => {
      expect(signSigningMaterial).toHaveBeenCalledTimes(1);
    });
  });

  it("explains prerequisite-blocked actions without presenting them as busy", async () => {
    const user = userEvent.setup();
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} />);

    await enterReadyCredential(user);

    const status = screen.getByText("Load projects and choose one to list jobs.");
    const listJobs = screen.getByRole("button", { name: "List jobs" });
    expect((listJobs as HTMLButtonElement).disabled).toBe(false);
    expect(listJobs.getAttribute("aria-disabled")).toBe("true");
    expect(listJobs.getAttribute("aria-describedby")).toBe(status.id);
    listJobs.focus();
    expect(document.activeElement).toBe(listJobs);
  });

  it("admits only one authentication verification command per running request", async () => {
    const user = userEvent.setup();
    const signSigningMaterial = vi.fn<typeof signRfc9421SigningMaterial>(signRfc9421SigningMaterial);
    const runAuthenticationVerification = vi.fn(
      () => new Promise<AuthenticationVerificationResult>(() => {})
    );
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ signSigningMaterial, runAuthenticationVerification }}
      />
    );
    await enterReadyCredential(user);
    const verify = screen.getByRole("button", {
      name: "Verify API authentication"
    });

    act(() => {
      verify.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      verify.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    await waitFor(() => expect(signSigningMaterial).toHaveBeenCalledOnce());
    await waitFor(() => {
      expect(runAuthenticationVerification).toHaveBeenCalledOnce();
    });
    expect((verify as HTMLButtonElement).disabled).toBe(true);
    expect(verify.getAttribute("aria-busy")).toBe("true");
  });

  it("imports a credential from a selected JSON file and resets the file input", async () => {
    const user = userEvent.setup();
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} />);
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

  it("clears unrelated text and releases file-read cancellation on failure", async () => {
    const user = userEvent.setup();
    const removeAbortListener = vi.spyOn(
      AbortSignal.prototype,
      "removeEventListener"
    );
    class ThrowingFileReader {
      result: string | null = null;
      error: DOMException | null = null;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onabort: (() => void) | null = null;

      readAsText() {
        throw new DOMException("Reader unavailable.", "NotReadableError");
      }

      abort() {}
    }
    vi.stubGlobal("FileReader", ThrowingFileReader);
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} />);
    const credentialJson = screen.getByLabelText(
      "Credential JSON"
    ) as HTMLTextAreaElement;
    fireEvent.change(credentialJson, { target: { value: "unrelated paste" } });

    await user.upload(
      screen.getByLabelText("API client-signing JSON"),
      new File([CREDENTIAL_JSON], "unreadable.json")
    );

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("import failed");
    });
    expect(credentialJson.value).toBe("");
    expect(removeAbortListener).toHaveBeenCalledWith(
      "abort",
      expect.any(Function)
    );
  });

  it("offers file and paste import together and imports a paste immediately", async () => {
    const user = userEvent.setup();
    const importClientSigningJson = vi.fn(importClientSigningJsonImpl);
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ importClientSigningJson }}
      />
    );

    expect(screen.getByLabelText("API client-signing JSON")).toBeTruthy();
    const credentialJson = screen.getByLabelText("Credential JSON");
    await waitFor(() => expect(document.activeElement).toBe(credentialJson));

    await user.paste(CREDENTIAL_JSON);

    await waitFor(() => expect(importClientSigningJson).toHaveBeenCalledOnce());
    expect(importClientSigningJson).toHaveBeenCalledWith(CREDENTIAL_JSON);
    await waitFor(() => {
      expect(screen.getAllByText(CREDENTIAL_ID).length).toBeGreaterThan(0);
    });
  });

  it("admits imported auth identity against the public API scalar", async () => {
    const user = userEvent.setup();
    const importClientSigningJson = vi.fn(async (jsonText: string) => ({
      ...await importClientSigningJsonImpl(jsonText),
      principalRef: "not-a-principal-ref"
    }));
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ importClientSigningJson }}
      />
    );

    await user.click(screen.getByLabelText("Credential JSON"));
    await user.paste(CREDENTIAL_JSON);

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("import failed");
    });
    expect(screen.queryByText(CREDENTIAL_ID)).toBeNull();
  });

  it("admits only one typed credential import command per edit", async () => {
    const importClientSigningJson = vi.fn(
      () => new Promise<ImportedSigningCredential>(() => {})
    );
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ importClientSigningJson }}
      />
    );
    fireEvent.change(screen.getByLabelText("Credential JSON"), {
      target: { value: CREDENTIAL_JSON }
    });
    const importButton = screen.getByRole("button", {
      name: "Import typed JSON"
    });

    act(() => {
      importButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      importButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    await waitFor(() => expect(importClientSigningJson).toHaveBeenCalledOnce());
  });

  it("retains invalid pasted JSON for inspection and correction", async () => {
    const user = userEvent.setup();
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} />);
    const credentialJson = screen.getByLabelText(
      "Credential JSON"
    ) as HTMLTextAreaElement;
    await user.click(credentialJson);

    await user.paste("not-json");

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("import failed");
    });
    expect(credentialJson.value).toBe("not-json");
    expect(document.activeElement).toBe(credentialJson);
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
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ importClientSigningJson }}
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

  it("supersedes a credential file read without leaving it active", () => {
    const readers: PendingFileReader[] = [];
    const abort = vi.fn();
    class PendingFileReader {
      result: string | null = null;
      error: DOMException | null = null;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onabort: (() => void) | null = null;

      constructor() {
        readers.push(this);
      }

      readAsText() {}
      abort() {
        abort();
        this.onabort?.();
      }
    }
    vi.stubGlobal("FileReader", PendingFileReader);
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} />);
    const fileInput = screen.getByLabelText(
      "API client-signing JSON"
    ) as HTMLInputElement;
    const first = new File([CREDENTIAL_JSON], "first.json", {
      type: "application/json"
    });
    const detached = new File([CREDENTIAL_JSON], "detached.json", {
      type: "application/json"
    });

    fireEvent.change(fileInput, { target: { files: [first] } });
    fireEvent.change(fileInput, { target: { files: [detached] } });

    expect(readers).toHaveLength(2);
    expect(abort).toHaveBeenCalledOnce();
  });

  it("ends file-read cancellation ownership before credential validation", async () => {
    const user = userEvent.setup();
    const imported = await importClientSigningJsonImpl(CREDENTIAL_JSON);
    let finishImport!: () => void;
    const importClientSigningJson = vi.fn(() =>
      new Promise<ImportedSigningCredential>((resolve) => {
        finishImport = () => resolve(imported);
      })
    );
    const abort = vi.fn();
    let reader: CompletedFileReader | undefined;
    class CompletedFileReader {
      result: string | null = null;
      error: DOMException | null = null;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onabort: (() => void) | null = null;

      constructor() {
        reader = this;
      }

      readAsText() {}
      abort() {
        abort();
        this.onabort?.();
      }
    }
    vi.stubGlobal("FileReader", CompletedFileReader);
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ importClientSigningJson }}
      />
    );

    const fileInput = screen.getByLabelText(
      "API client-signing JSON"
    ) as HTMLInputElement;
    fireEvent.change(fileInput, {
      target: {
        files: [new File([CREDENTIAL_JSON], "credential.json")]
      }
    });
    reader!.result = CREDENTIAL_JSON;
    reader!.onload?.();
    await waitFor(() => expect(importClientSigningJson).toHaveBeenCalledOnce());

    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(abort).not.toHaveBeenCalled();
    finishImport();
    await Promise.resolve();
    expect(screen.queryByText(CREDENTIAL_ID)).toBeNull();
  });

  it("retains the loaded credential until replacement succeeds or is cancelled", async () => {
    const user = userEvent.setup();
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} />);
    await enterReadyCredential(user);

    await user.click(screen.getByRole("button", { name: "Replace" }));
    await user.type(screen.getByLabelText("Credential JSON"), "not-json");
    await user.click(screen.getByRole("button", { name: "Import typed JSON" }));

    expect(screen.getByRole("alert").textContent).toContain("import failed");
    expect((screen.getByLabelText("Credential JSON") as HTMLTextAreaElement).value)
      .toBe("not-json");
    expect(screen.getAllByText("principal:nmr-dev").length).toBeGreaterThan(0);

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByLabelText("Credential JSON")).toBeNull();
    expect(screen.getAllByText(CREDENTIAL_ID).length).toBeGreaterThan(0);
  });

  it("clears and blocks a retained paste after an oversized edit", async () => {
    const user = userEvent.setup();
    const importClientSigningJson = vi.fn(importClientSigningJsonImpl);
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ importClientSigningJson }}
      />
    );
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
      "Client-signing credential import failed.\nThe document exceeds the 64 KiB limit."
    );
    expect(textarea.value).toBe("");
    const importButton = screen.getByRole("button", {
      name: "Import typed JSON"
    }) as HTMLButtonElement;
    expect(importButton.disabled).toBe(true);
    await user.click(importButton);
    expect(importClientSigningJson).not.toHaveBeenCalled();

    fireEvent.change(textarea, { target: { value: CREDENTIAL_JSON } });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(importButton.disabled).toBe(false);
    await user.click(importButton);
    await waitFor(() => expect(importClientSigningJson).toHaveBeenCalledOnce());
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
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ importClientSigningJson }}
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
        "Client-signing credential import failed.\nThe document exceeds the 64 KiB limit."
      );
    });
    expect(screen.queryByText("Credential loaded.")).toBeNull();
  });

  it("invalidates an in-flight Job-create lease when a new API origin commits", async () => {
    const user = userEvent.setup();
    const nextOrigin = "https://next-api.example.test";
    let changeOrigin!: () => void;
    let requestSignal: AbortSignal | undefined;
    let signalAbortedAtParentLayout = false;
    let finishCreate!: (result: JobCreateResult) => void;
    const runJobCreate = vi.fn((request: SignedJobCreateRequest) => {
      requestSignal = request.signal;
      return new Promise<JobCreateResult>((resolve) => {
        finishCreate = resolve;
      });
    });
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [])
    }));

    function OriginChangeHarness() {
      const [origin, setOrigin] = useState(RUNTIME_CONFIG.nmrApiOrigin);
      changeOrigin = () => {
        startTransition(() => setOrigin(nextOrigin));
      };
      useLayoutEffect(() => {
        if (origin !== nextOrigin) return;
        signalAbortedAtParentLayout = requestSignal?.aborted === true;
      }, [origin]);
      return (
        <NmrWorkspace
          runtimeConfig={{ nmrApiOrigin: origin }}
          workspacePorts={{ runJobCreate, runJobList }}
        />
      );
    }

    render(<OriginChangeHarness />);
    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Create job" }));
    await waitFor(() => expect(runJobCreate).toHaveBeenCalledOnce());
    expect(screen.getByRole("button", { name: "Stop waiting" })).toBeTruthy();
    for (let index = 0; index <= DEVELOPER_REQUEST_HISTORY_LIMIT; index += 1) {
      await user.click(screen.getByRole("button", { name: "List jobs" }));
      await waitFor(() => expect(runJobList).toHaveBeenCalledTimes(index + 1));
    }

    await act(async () => changeOrigin());

    expect(signalAbortedAtParentLayout).toBe(true);
    expect(screen.queryByRole("button", { name: "Stop waiting" })).toBeNull();
    expect(screen.getByText("Submission being recovered")).toBeTruthy();
    expect((
      screen.getByLabelText("Request and response details") as HTMLTextAreaElement
    ).value).toBe("The current action has not produced signed request details.");
    expect((screen.getByLabelText(
      "Unresolved Job submission evidence"
    ) as HTMLTextAreaElement).value).toContain('"cause": "stopped-waiting"');

    await act(async () => {
      finishCreate({
        status: "committed",
        httpStatus: 201,
        response: validJobCreateResponse({ replayed: false })
      });
      await Promise.resolve();
    });
    expect((screen.getByRole("button", {
      name: "Retry same submission"
    }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Submission being recovered")).toBeTruthy();
  });

  it("shows an explicit HTTPS-required state for local HTTP API origins", async () => {
    const user = userEvent.setup();
    render(<NmrWorkspace runtimeConfig={{ nmrApiOrigin: "http://127.0.0.1:8000" }} />);

    await enterCredential(user);

    await waitFor(() => {
      expect(screen.getByText("Signed requests require an HTTPS API origin.")).toBeTruthy();
    });
  });

  it("shows a safe import error without echoing importer exceptions", async () => {
    const user = userEvent.setup();
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{
          importClientSigningJson: async () => {
            throw new Error("private PEM and CryptoKey details must stay hidden");
          }
        }}
      />
    );

    await user.type(screen.getByLabelText("Credential JSON"), "secret PEM text");
    await user.click(screen.getByRole("button", { name: "Import typed JSON" }));

    await waitFor(() => {
      expect(
        screen.getByText(
          "Client-signing credential import failed. The document could not be imported."
        )
      ).toBeTruthy();
    });
    expect(screen.getByRole("alert").textContent).not.toContain("secret PEM text");
    expect((screen.getByLabelText("Credential JSON") as HTMLTextAreaElement).value)
      .toBe("secret PEM text");
  });

  it("cancels a pending import and ignores its eventual result", async () => {
    const user = userEvent.setup();
    let resolveImport!: (credential: ImportedSigningCredential) => void;
    const pendingImport = new Promise<ImportedSigningCredential>((resolve) => {
      resolveImport = resolve;
    });
    const importClientSigningJson = vi.fn(() => pendingImport);
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ importClientSigningJson }}
      />
    );

    await user.type(screen.getByLabelText("Credential JSON"), "pending");
    await user.click(screen.getByRole("button", { name: "Import typed JSON" }));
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
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ importClientSigningJson }}
      />
    );

    await user.type(screen.getByLabelText("Credential JSON"), "pending");
    await user.click(screen.getByRole("button", { name: "Import typed JSON" }));
    await waitFor(() => {
      expect(importClientSigningJson).toHaveBeenCalledTimes(1);
    });

    unmount();
    resolveImport({} as ImportedSigningCredential);
    await Promise.resolve();

    expect(error).not.toHaveBeenCalled();
  });

  it("explains and retains bounded, redacted request diagnostics", async () => {
    const user = userEvent.setup();
    const runAuthenticationVerification = vi.fn(async (): Promise<AuthenticationVerificationResult> => ({
      status: "success",
      httpStatus: 204
    }));
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runAuthenticationVerification }}
      />
    );

    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Verify API authentication" }));

    await waitFor(() => {
      expect(
        screen.getAllByText("API authenticated the signed request (204)").length
      ).toBeGreaterThan(0);
    });
    expect(runAuthenticationVerification).toHaveBeenCalledWith({
      signedRequest: expect.objectContaining({
        method: "GET",
        url: "https://api.example.test/v1/authentication/verify",
        headers: expect.objectContaining({
          "Signature-Input": expect.stringContaining("sig-abc="),
          Signature: expect.stringContaining("sig-abc=:")
        })
      }),
      expectedApiOrigin: "https://api.example.test",
      signal: expect.any(AbortSignal)
    });

    const details = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    expect(details.value).toContain('"kind": "response"');
    expect(details.value).toContain('"status": 204');
    expect(details.value).toContain('"Signature-Input": "[redacted]"');
    expect(details.value).toContain('"Signature": "[redacted]"');
    expect(details.value).not.toContain(CREDENTIAL_ID);
    expect(screen.getByText(/at most 20 request preparations and signed attempts/)).toBeTruthy();
    expect(screen.getByText(/request and response bodies are never included/)).toBeTruthy();
    expect(screen.getByText("1 / 20 retained")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Load projects" }));
    await waitFor(() => expect(screen.getByText("2 / 20 retained")).toBeTruthy());

    const developerPanel = screen.getByText("Developer details").closest("details");
    expect(developerPanel).not.toBeNull();
    const requestAges = within(developerPanel as HTMLElement).getAllByText(
      "less than a minute ago"
    );
    expect(requestAges).toHaveLength(2);
    expect(requestAges.every((age) => age.tagName === "TIME")).toBe(true);
    expect(requestAges.every((age) => age.getAttribute("title")?.endsWith("Z"))).toBe(true);

    expect(JSON.parse((screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement).value)).toMatchObject({ owner: "project-list" });
    expect(JSON.parse((screen.getByLabelText(
      "Earlier request and response details 1"
    ) as HTMLTextAreaElement).value)).toMatchObject({
      owner: "authentication-verification",
      outcome: { kind: "response", status: 204 }
    });
  });

  it("classifies malformed verification success as a client-side outcome", async () => {
    const user = userEvent.setup();
    const runAuthenticationVerification = vi.fn(async (): Promise<AuthenticationVerificationResult> => ({
      status: "malformed-response",
      httpStatus: 204,
      reason: "cache-control",
      message: "Authentication-verification response did not match the API contract."
    }));
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runAuthenticationVerification }}
      />
    );

    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Verify API authentication" }));
    await waitFor(() => {
      expect(
        screen.getAllByText(
          "Authentication-verification response did not match the API contract. (204)"
        ).length
      ).toBeGreaterThan(0);
    });

    const details = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    expect(details.value).toContain('"kind": "client"');
    expect(details.value).toContain('"cause": "malformed-response"');
    expect(details.value).toContain('"responseStatus": 204');
  });

  it("clears stale verification results when credential inputs change", async () => {
    const user = userEvent.setup();
    const runAuthenticationVerification = vi.fn(async (): Promise<AuthenticationVerificationResult> => ({
      status: "success",
      httpStatus: 204
    }));
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runAuthenticationVerification }}
      />
    );

    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Verify API authentication" }));
    await waitFor(() => {
      expect(screen.getAllByText("API authenticated the signed request (204)").length).toBeGreaterThan(0);
    });

    await replaceCredential(user);

    await waitFor(() => {
      expect(screen.getByText(
        "The current action has not produced signed request details."
      )).toBeTruthy();
    });
    expect(
      within(screen.getByText("API authentication").closest("li")!).getByText(
        "Not run"
      )
    ).toBeTruthy();
    expect(
      within(screen.getByText("API origin").closest("li")!).getByText(
        RUNTIME_CONFIG.nmrApiOrigin
      )
    ).toBeTruthy();
    expect(screen.queryByText("API authenticated the signed request (204)")).toBeNull();
  });

  it("does not restore stale verification results after a credential edit", async () => {
    const user = userEvent.setup();
    let resolveVerification: ((result: AuthenticationVerificationResult) => void) | undefined;
    const runAuthenticationVerification = vi.fn(
      async (): Promise<AuthenticationVerificationResult> =>
        new Promise((resolve) => {
          resolveVerification = resolve;
        })
    );
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runAuthenticationVerification }}
      />
    );

    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Verify API authentication" }));
    await waitFor(() => {
      expect(screen.getAllByText("Verifying authentication").length).toBeGreaterThan(0);
    });

    await replaceCredential(user);
    resolveVerification?.({
      status: "success",
      httpStatus: 204
    });

    await waitFor(() => {
      expect(screen.getByText(
        "The current action has not produced signed request details."
      )).toBeTruthy();
    });
    expect(
      within(screen.getByText("API authentication").closest("li")!).getByText(
        "Not run"
      )
    ).toBeTruthy();
    expect(screen.queryByText("API authenticated the signed request (204)")).toBeNull();
  });

  it("does not restore stale verification errors after a credential edit", async () => {
    const user = userEvent.setup();
    let rejectVerification: ((error: Error) => void) | undefined;
    let verificationSignal: AbortSignal | undefined;
    const runAuthenticationVerification = vi.fn(
      async (request: SignedAuthenticationVerificationRequest): Promise<AuthenticationVerificationResult> => {
        verificationSignal = request.signal;
        return new Promise((_resolve, reject) => {
          rejectVerification = reject;
        })
      }
    );
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runAuthenticationVerification }}
      />
    );

    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Verify API authentication" }));
    await waitFor(() => {
      expect(screen.getAllByText("Verifying authentication").length).toBeGreaterThan(0);
    });

    await replaceCredential(user);
    expect(verificationSignal?.aborted).toBe(true);
    rejectVerification?.(new Error("stale verification failed"));

    await waitFor(() => {
      expect(screen.getByText(
        "The current action has not produced signed request details."
      )).toBeTruthy();
    });
    const stoppedRequest = screen.getByLabelText(
      "Earlier request and response details 1"
    ) as HTMLTextAreaElement;
    expect(stoppedRequest.value).toContain(
      '"owner": "authentication-verification"'
    );
    expect(stoppedRequest.value).toContain('"cause": "stopped-waiting"');
    expect(
      within(screen.getByText("API authentication").closest("li")!).getByText(
        "Not run"
      )
    ).toBeTruthy();
    expect(screen.queryByText("stale verification failed")).toBeNull();
  });

  it("keeps successful verification details when project_ref changes", async () => {
    const user = userEvent.setup();
    const runAuthenticationVerification = vi.fn(async (): Promise<AuthenticationVerificationResult> => ({
      status: "success",
      httpStatus: 204
    }));
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runAuthenticationVerification }}
      />
    );

    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Verify API authentication" }));
    await waitFor(() => {
      expect(screen.getAllByText("API authenticated the signed request (204)").length).toBeGreaterThan(0);
    });
    const details = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    expect(details.value).toContain('"owner": "authentication-verification"');
    expect(details.value).toContain('"status": 204');

    await selectProjectScope(user);

    await waitFor(() => {
      expect(screen.getAllByText("API authenticated the signed request (204)").length).toBeGreaterThan(0);
    });
    expect(details.value).toContain('"owner": "analysis-kind-list"');
    expect(details.value).toContain('"status": 200');
    expect(screen.queryByText("Not run")).toBeNull();
  });

  it("allows in-flight verification to complete after project_ref changes", async () => {
    const user = userEvent.setup();
    let resolveVerification: ((result: AuthenticationVerificationResult) => void) | undefined;
    const runAuthenticationVerification = vi.fn(
      async (): Promise<AuthenticationVerificationResult> =>
        new Promise((resolve) => {
          resolveVerification = resolve;
        })
    );
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runAuthenticationVerification }}
      />
    );

    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Verify API authentication" }));
    await waitFor(() => {
      expect(screen.getAllByText("Verifying authentication").length).toBeGreaterThan(0);
    });

    await selectProjectScope(user);
    resolveVerification?.({
      status: "success",
      httpStatus: 204
    });

    await waitFor(() => {
      expect(screen.getAllByText("API authenticated the signed request (204)").length).toBeGreaterThan(0);
    });
    expect(
      (screen.getByLabelText("Request and response details") as HTMLTextAreaElement)
        .value
    ).toContain('"owner": "analysis-kind-list"');
  });

  it("keeps newer job-list developer details when older verification finishes", async () => {
    const user = userEvent.setup();
    let resolveVerification: ((result: AuthenticationVerificationResult) => void) | undefined;
    const runAuthenticationVerification = vi.fn(
      async (): Promise<AuthenticationVerificationResult> =>
        new Promise((resolve) => {
          resolveVerification = resolve;
        })
    );
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [])
    }));
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runAuthenticationVerification, runJobList }}
      />
    );

    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Verify API authentication" }));
    await waitFor(() => {
      expect(runAuthenticationVerification).toHaveBeenCalledTimes(1);
    });

    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await waitFor(() => {
      expect(screen.getByText("0 Jobs shown.")).toBeTruthy();
    });
    const details = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    expect(details.value).toContain('"owner": "job-list"');

    resolveVerification?.({
      status: "success",
      httpStatus: 204
    });

    await waitFor(() => {
      expect(screen.getAllByText("API authenticated the signed request (204)").length).toBeGreaterThan(0);
    });
    expect(details.value).toContain('"owner": "job-list"');
    expect(details.value).toContain("project_ref=%5Bredacted%5D");
    expect(details.value).not.toContain("project%3Aalpha");
  });

  it("keeps newer verification details when an older job list finishes", async () => {
    const user = userEvent.setup();
    let resolveJobList: ((result: JobListResult) => void) | undefined;
    const runJobList = vi.fn(
      async (): Promise<JobListResult> =>
        new Promise((resolve) => {
          resolveJobList = resolve;
        })
    );
    const runAuthenticationVerification = vi.fn(async (): Promise<AuthenticationVerificationResult> => ({
      status: "success",
      httpStatus: 204
    }));
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runJobList, runAuthenticationVerification }}
      />
    );

    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await waitFor(() => {
      expect(runJobList).toHaveBeenCalledTimes(1);
    });

    await user.click(screen.getByRole("button", { name: "Verify API authentication" }));
    await waitFor(() => {
      expect(screen.getAllByText("API authenticated the signed request (204)").length).toBeGreaterThan(0);
    });
    const details = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    expect(details.value).toContain('"owner": "authentication-verification"');

    resolveJobList?.({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [])
    });

    await waitFor(() => {
      expect(screen.getByText("0 Jobs shown.")).toBeTruthy();
    });
    expect(details.value).toContain('"owner": "authentication-verification"');
    expect(details.value).toContain("/v1/authentication/verify");
  });

  it("exposes only typed input failures before signed request details exist", async () => {
    const user = userEvent.setup();
    const runAuthenticationVerification = vi.fn(async (): Promise<AuthenticationVerificationResult> => ({
      status: "success",
      httpStatus: 204
    }));
    const buildJobListUrl = vi.fn()
      .mockImplementationOnce(() => {
        throw new RequestInputError({
          code: "job-list-project-ref-missing"
        });
      })
      .mockImplementationOnce(() => {
        throw new Error("Project reference is required for the job-list query.");
      });
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runAuthenticationVerification, buildJobListUrl }}
      />
    );

    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "Verify API authentication" }));
    await waitFor(() => {
      expect(screen.getAllByText("API authenticated the signed request (204)").length).toBeGreaterThan(0);
    });
    expect(
      (screen.getByLabelText("Request and response details") as HTMLTextAreaElement)
        .value
    ).toContain('"owner": "authentication-verification"');

    await user.click(screen.getByRole("button", { name: "List jobs" }));

    await waitFor(() => {
      expect(
        screen.getByText("Project reference is required for the job-list query.")
      ).toBeTruthy();
    });
    expect(
      (screen.getByLabelText("Request and response details") as HTMLTextAreaElement)
        .value
    ).toBe("The current action has not produced signed request details.");

    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await waitFor(() => {
      expect(screen.getByText("Job list could not be signed.")).toBeTruthy();
    });
  });

  it("retains signed request evidence when the job-list port throws", async () => {
    const user = userEvent.setup();
    const privateFailure = "private job-list adapter failure";
    const runJobList = vi.fn().mockRejectedValue(new Error(privateFailure));
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runJobList }}
      />
    );

    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));

    await screen.findByText("Job list could not be loaded.");
    const details = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    expect(JSON.parse(details.value)).toMatchObject({
      owner: "job-list",
      method: "GET",
      outcome: {
        kind: "client",
        cause: "port-failure",
        message: "The job-list port failed after signed request handoff."
      }
    });
    expect(details.value).not.toContain(privateFailure);
    expect(details.value).not.toContain("project:alpha");
    expect(details.value).toContain("project_ref=%5Bredacted%5D");
  });

  it("distinguishes response processing from a job-list port failure", async () => {
    const user = userEvent.setup();
    const privateFailure = "private response accessor failure";
    const result = {
      status: "success",
      httpStatus: 200,
      get response(): never {
        throw new Error(privateFailure);
      }
    } as JobListResult;
    const runJobList = vi.fn(async () => result);
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList
    }} />);

    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));

    await screen.findByText("Job list could not be loaded.");
    const details = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    expect(JSON.parse(details.value).outcome).toEqual({
      kind: "client",
      cause: "response-processing-failure",
      message: "The job-list response could not be processed."
    });
    expect(details.value).not.toContain(privateFailure);
  });

  it("keeps 403 distinct from authentication failure", async () => {
    const user = userEvent.setup();
    const verificationResults: AuthenticationVerificationResult[] = [
      {
        status: "problem",
        httpStatus: 403,
        problem: {
          status: 403,
          title: "Authorization denied",
          type: "urn:nmr-api:problem:authorization-denied"
        },
        problemSource: "problem-json"
      },
      {
        status: "authentication-failure",
        httpStatus: 401,
        problem: { status: 401, title: "Invalid signature" },
        problemSource: "problem-json"
      },
      {
        status: "authentication-failure",
        httpStatus: 401,
        problem: { status: 401, title: "Signature expired" },
        problemSource: "problem-json"
      }
    ];
    const runAuthenticationVerification = vi.fn(
      async (_request: SignedAuthenticationVerificationRequest): Promise<AuthenticationVerificationResult> => {
        const result = verificationResults.shift();
        if (result === undefined) {
          throw new Error("Unexpected authentication-verification call.");
        }
        return result;
      }
    );
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runAuthenticationVerification }}
      />
    );

    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Verify API authentication" }));
    await waitFor(() => {
      expect(
        screen.getAllByText("Problem (403): Authorization denied").length
      ).toBeGreaterThan(
        0
      );
    });
    await user.click(screen.getByRole("button", { name: "Verify API authentication" }));
    await waitFor(() => {
      expect(
        screen.getAllByText("Authentication failed (401): Invalid signature").length
      ).toBeGreaterThan(0);
    });
    await user.click(screen.getByRole("button", { name: "Verify API authentication" }));
    await waitFor(() => {
      expect(
        screen.getAllByText("Authentication failed (401): Signature expired").length
      ).toBeGreaterThan(0);
    });
  });

  it("shows an external Problem message without interpreting it", async () => {
    const user = userEvent.setup();
    const runAuthenticationVerification = vi.fn(
      async (): Promise<AuthenticationVerificationResult> => ({
        status: "problem",
        httpStatus: 502,
        problem: {
          status: 502,
          title: "Gateway could not reach the NMR API",
          type: "urn:nmr-edge:problem:upstream-unavailable",
          detail: "The API is unavailable or is not connected to the edge network."
        },
        problemSource: "informative-problem-json",
        contractIssues: ["request-id", "body"]
      })
    );
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runAuthenticationVerification }}
      />
    );

    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", {
      name: "Verify API authentication"
    }));

    await waitFor(() => {
      expect(screen.getAllByText(
        "Problem (502): Gateway could not reach the NMR API: " +
          "The API is unavailable or is not connected to the edge network."
      ).length).toBeGreaterThan(0);
    });
  });

  it("persists opt-in verbose logging and redacts verification facts", async () => {
    const user = userEvent.setup();
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const runAuthenticationVerification = vi.fn(async (): Promise<AuthenticationVerificationResult> => ({
      status: "success",
      httpStatus: 204
    }));
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runAuthenticationVerification }}
      />
    );

    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Verify API authentication" }));
    await waitFor(() => {
      expect(screen.getAllByText("API authenticated the signed request (204)").length).toBeGreaterThan(0);
    });
    expect(log).not.toHaveBeenCalled();

    await toggleVerboseLogging(user);
    expect(readVerboseLogging()).toBe(true);
    await user.click(screen.getByRole("button", { name: "Verify API authentication" }));

    await waitFor(() => {
      expect(log).toHaveBeenCalledWith("[nmr-gui] authentication-verification", {
        headers: {
          "Signature-Input": "[redacted]",
          Signature: "[redacted]"
        },
        status: 204
      });
    });
  });

  it("honors verbose logging opt-out before verification completes", async () => {
    const user = userEvent.setup();
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    let resolveVerification: ((result: AuthenticationVerificationResult) => void) | undefined;
    const runAuthenticationVerification = vi.fn(
      async (): Promise<AuthenticationVerificationResult> =>
        new Promise((resolve) => {
          resolveVerification = resolve;
        })
    );
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runAuthenticationVerification }}
      />
    );

    await enterReadyCredential(user);
    await toggleVerboseLogging(user);
    await user.click(screen.getByRole("button", { name: "Verify API authentication" }));
    await waitFor(() => {
      expect(screen.getAllByText("Verifying authentication").length).toBeGreaterThan(0);
    });

    await toggleVerboseLogging(user);
    resolveVerification?.({
      status: "success",
      httpStatus: 204
    });

    await waitFor(() => {
      expect(screen.getAllByText("API authenticated the signed request (204)").length).toBeGreaterThan(0);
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
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ buildJobListUrl, runJobList }}
      />
    );

    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));

    await waitFor(() => {
      expect(runJobList).toHaveBeenCalledTimes(1);
    });
    expect(buildJobListUrl).toHaveBeenCalledWith(expect.anything(), {
      projectRef: testProjectRef("project:alpha"),
      limit: 100
    });
    expect(runJobList).toHaveBeenCalledWith(
      {
        signedRequest: expect.objectContaining({
          method: "GET",
          url: "https://api.example.test/v1/jobs?project_ref=project%3Aalpha",
          headers: expect.objectContaining({
            "Signature-Input": expect.stringContaining("sig-abc="),
            Signature: expect.stringContaining("sig-abc=:")
          })
        }),
        expectedApiOrigin: "https://api.example.test",
        signal: expect.any(AbortSignal)
      }
    );
  });

  it("renders successful job list jobs as a bounded first-page diagnostic", async () => {
    const user = userEvent.setup();
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [
        {
          actorRef: testPrincipalRef("principal:one"),
          analysisKindRef: testAnalysisKindRef("hnmr"),
          createdAt: "2026-07-09T10:11:12Z",
          description: requireJobDescription(
            "test Job description",
            "Proton reference calculation"
          ),
          jobRef: TEST_JOB_REFS.one,
          operationRef: testOperationRef("operation:one"),
          projectRef: testProjectRef("project:alpha"),
          requestFingerprint: FINGERPRINT,
          specificationFingerprint: FINGERPRINT,
          state: "submitted"
        }
      ], testJobListCursor("page_two"))
    }));
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runJobList }}
      />
    );

    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));

    await waitFor(() => {
      expect(screen.getByText("1 Job shown.")).toBeTruthy();
    });
    expect(screen.getByText("job:one")).toBeTruthy();
    expect(screen.getByTitle("2026-07-09T10:11:12Z")).toBeTruthy();
    expect(screen.getByText(/Status: Submitted/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Load more jobs" })).toBeTruthy();
    expect(screen.queryByText("Next cursor: page_two")).toBeNull();
  });

  it("clears stale job list results when project_ref or credential inputs change", async () => {
    const user = userEvent.setup();
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [])
    }));
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runJobList }}
      />
    );

    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await waitFor(() => {
      expect(screen.getByText("0 Jobs shown.")).toBeTruthy();
    });

    await user.selectOptions(projectScopeSelect(), "project:next");
    await waitFor(() => {
      expect(screen.getByText("Job list not run.")).toBeTruthy();
    });
    expect(screen.queryByText("0 Jobs shown.")).toBeNull();

    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await waitFor(() => {
      expect(screen.getByText("0 Jobs shown.")).toBeTruthy();
    });
    await replaceCredential(user);
    await waitFor(() => {
      expect(screen.getByText("Job list not run.")).toBeTruthy();
    });
    expect(screen.queryByText("0 Jobs shown.")).toBeNull();
  });

  it("clears AnalysisKind scope when credential authority changes", async () => {
    const user = userEvent.setup();
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} />);
    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    expect((screen.getByLabelText("Analysis kind") as HTMLSelectElement).value)
      .toBe("nmr");

    await replaceCredential(user);
    await selectProjectScope(user);

    expect((screen.getByLabelText("Analysis kind") as HTMLSelectElement).value)
      .toBe("");
    expect(screen.getByRole("button", { name: "Create job" })
      .getAttribute("aria-disabled")).toBe("true");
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
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runJobList }}
      />
    );

    await enterReadyCredential(user);
    await selectProjectScope(user);
    await toggleVerboseLogging(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await waitFor(() => {
      expect(runJobList).toHaveBeenCalledTimes(1);
    });

    fireEvent.change(projectScopeSelect(), {
      target: { value: "project:next" }
    });
    expect(jobListSignal?.aborted).toBe(true);
    rejectJobList?.(new Error("stale job-list failed"));

    await waitFor(() => {
      expect(screen.getByText("Job list not run.")).toBeTruthy();
    });
    expect(screen.queryByText("stale job-list failed")).toBeNull();
    expect(log).not.toHaveBeenCalledWith(
      "[nmr-gui] job-list",
      expect.anything()
    );
  });

  it("keeps job list developer details free of credential and signature leaks", async () => {
    const user = userEvent.setup();
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "authentication-failure",
      httpStatus: 401,
      problem: {
        status: 401,
        title: `Denied ${CREDENTIAL_ID} project:alpha project%3Aalpha sig-abc=:secret:`,
      },
      problemSource: "problem-json"
    }));
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runJobList }}
      />
    );

    await enterReadyCredential(user);
    await selectProjectScope(user, "project:alpha");
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await waitFor(() => {
      expect(
        screen.getByText(
          "Authentication failure (401): Denied [redacted] [redacted] [redacted] [redacted]"
        )
      ).toBeTruthy();
    });

    const details = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    expect(details.value).toContain('"Signature-Input": "[redacted]"');
    expect(details.value).toContain('"Signature": "[redacted]"');
    expect(details.value).toContain(
      '"summary": "Denied [redacted] [redacted] [redacted] [redacted]"'
    );
    expect(details.value).toContain("project_ref=%5Bredacted%5D");
    expect(details.value).not.toContain(CREDENTIAL_ID);
    expect(details.value).not.toContain("project:alpha");
    expect(details.value).not.toContain("project%3Aalpha");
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
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runJobList }}
      />
    );

    await enterReadyCredential(user);
    await toggleVerboseLogging(user);
    await selectProjectScope(user);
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
    const buildSigningMaterial = vi.fn<typeof buildRfc9421SigningMaterial>(buildRfc9421SigningMaterial);
    const signSigningMaterial = vi.fn<typeof signRfc9421SigningMaterial>(signRfc9421SigningMaterial);
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "committed",
      httpStatus: 201,
      response: validJobCreateResponse()
    }));
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{
          buildSigningMaterial,
          signSigningMaterial,
          runJobCreate
        }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    const generatedJobRef = (screen.getByLabelText("job_ref") as HTMLInputElement).value;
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
        job_ref: generatedJobRef,
        operation_ref: "operation:one",
        project_ref: "project:alpha",
        analysis_kind_ref: "nmr",
        description: "Proton reference calculation",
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
        signedRequest: expect.objectContaining({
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
            job_ref: generatedJobRef,
            operation_ref: "operation:one",
            project_ref: "project:alpha",
            analysis_kind_ref: "nmr",
            description: "Proton reference calculation",
            specification: { charge: 0, basis: "sto-3g" }
          })
        }),
        expectedApiOrigin: "https://api.example.test",
        expectedActorRef: "principal:nmr-dev",
        signal: expect.any(AbortSignal)
      }
    );
  });

  it("rejects a signed job-create body mismatch before transport", async () => {
    const user = userEvent.setup();
    const signedBody = "{\"signed\":\"body-b\"}";
    const signSigningMaterial = vi.fn(
      async (
        credential: ImportedSigningCredential,
        material: Awaited<ReturnType<typeof buildRfc9421SigningMaterial>>
      ) => {
        if (material.method !== "POST") {
          return signRfc9421SigningMaterial(credential, material);
        }
        const mismatchedMaterial = await buildRfc9421SigningMaterial({
          method: "POST",
          url: material.url,
          credentialId: material.credentialId,
          body: signedBody,
          contentType: "application/json"
        });
        return signRfc9421SigningMaterial(credential, mismatchedMaterial);
      }
    );
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "committed",
      httpStatus: 201,
      response: validJobCreateResponse()
    }));
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ signSigningMaterial, runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Create job" }));

    await waitFor(() => {
      expect(
        screen.getByText(
          "Job create could not be signed."
        )
      ).toBeTruthy();
    });
    expect(runJobCreate).not.toHaveBeenCalled();
  });

  it("rejects a structural copy returned by an injected signer port", async () => {
    const user = userEvent.setup();
    const signSigningMaterial = vi.fn(
      async (
        credential: ImportedSigningCredential,
        material: Awaited<ReturnType<typeof buildRfc9421SigningMaterial>>
      ) => {
        const signed = await signRfc9421SigningMaterial(credential, material);
        if (material.method !== "POST") return signed;
        const { body: _body, ...signedWithoutBody } = signed;
        return signedWithoutBody as unknown as Rfc9421SignedRequest;
      }
    );
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "committed",
      httpStatus: 201,
      response: validJobCreateResponse()
    }));
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ signSigningMaterial, runJobCreate }}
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

  it("blocks an invalid analysis input before signing", async () => {
    const user = userEvent.setup();
    const signSigningMaterial = vi.fn<typeof signRfc9421SigningMaterial>(signRfc9421SigningMaterial);
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "committed",
      httpStatus: 201,
      response: validJobCreateResponse()
    }));
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ signSigningMaterial, runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateForm(user, "{not-json");
    signSigningMaterial.mockClear();
    await user.click(screen.getByRole("button", { name: "Create job" }));

    await waitFor(() => {
      expect(
        screen.getByText("Job-create specification must be valid JSON.")
      ).toBeTruthy();
    });
    expect(signSigningMaterial).not.toHaveBeenCalled();
    expect(runJobCreate).not.toHaveBeenCalled();
  });

  it("keeps an invalid Job description visible and blocks signing", async () => {
    const user = userEvent.setup();
    const signSigningMaterial = vi.fn<typeof signRfc9421SigningMaterial>(signRfc9421SigningMaterial);
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "committed",
      httpStatus: 201,
      response: validJobCreateResponse()
    }));
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ signSigningMaterial, runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateFormWithValues(user, {
      projectRef: testProjectRef("project:alpha"),
      analysisKindRef: "nmr",
      description: "invalid\u0000description",
      specificationJson: "{}"
    });
    signSigningMaterial.mockClear();
    await user.click(screen.getByRole("button", { name: "Create job" }));

    expect(
      (screen.getByLabelText("Job description") as HTMLTextAreaElement).value
    ).toBe("invalid\u0000description");
    await screen.findByText(
      "Job description is invalid. Enter at least one Unicode character; null and invalid Unicode characters are not allowed."
    );
    expect(signSigningMaterial).not.toHaveBeenCalled();
    expect(runJobCreate).not.toHaveBeenCalled();
  });

  it("blocks non-integer job-create specification numbers before signing", async () => {
    const user = userEvent.setup();
    const signSigningMaterial = vi.fn<typeof signRfc9421SigningMaterial>(signRfc9421SigningMaterial);
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "committed",
      httpStatus: 201,
      response: validJobCreateResponse()
    }));
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ signSigningMaterial, runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateForm(user, "{\"fractional\": 1.5}");
    signSigningMaterial.mockClear();
    await user.click(screen.getByRole("button", { name: "Create job" }));

    await waitFor(() => {
      expect(
        screen.getByText("Job-create specification may contain null, text, booleans, whole numbers from -9,007,199,254,740,991 to 9,007,199,254,740,991, arrays, and objects. Fractional and out-of-range numbers are not accepted.")
      ).toBeTruthy();
    });
    expect(signSigningMaterial).not.toHaveBeenCalled();
    expect(runJobCreate).not.toHaveBeenCalled();
  });

  it("explains ambiguous duplicate specification names before signing", async () => {
    const user = userEvent.setup();
    const signSigningMaterial = vi.fn<typeof signRfc9421SigningMaterial>(signRfc9421SigningMaterial);
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "committed",
      httpStatus: 201,
      response: validJobCreateResponse()
    }));
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ signSigningMaterial, runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateForm(user, '{"basis":1,"b\\u0061sis":2}');
    signSigningMaterial.mockClear();
    await user.click(screen.getByRole("button", { name: "Create job" }));

    await waitFor(() => {
      expect(
        screen.getByText(
          "Job-create specification must not contain duplicate object names."
        )
      ).toBeTruthy();
    });
    expect(signSigningMaterial).not.toHaveBeenCalled();
    expect(runJobCreate).not.toHaveBeenCalled();
  });

  it("blocks over-depth job-create specifications before signing", async () => {
    const user = userEvent.setup();
    const signSigningMaterial = vi.fn<typeof signRfc9421SigningMaterial>(signRfc9421SigningMaterial);
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "committed",
      httpStatus: 201,
      response: validJobCreateResponse()
    }));
    const specificationJson =
      "[".repeat(65) + "null" + "]".repeat(65);
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ signSigningMaterial, runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateForm(user, specificationJson);
    const jobRef = (screen.getByLabelText("job_ref") as HTMLInputElement).value;
    const operationRef = (
      screen.getByLabelText("operation_ref") as HTMLInputElement
    ).value;
    signSigningMaterial.mockClear();
    await user.click(screen.getByRole("button", { name: "Create job" }));

    await waitFor(() => {
      expect(
        screen.getByText(
          "Job-create specification exceeds the API contract nesting-depth limit of 64."
        )
      ).toBeTruthy();
    });
    expect(
      (screen.getByLabelText("Analysis input (JSON for the current API)") as HTMLTextAreaElement).value
    ).toBe(specificationJson);
    fireEvent.change(screen.getByLabelText("Analysis input (JSON for the current API)"), {
      target: { value: "{}" }
    });
    expect((screen.getByLabelText("job_ref") as HTMLInputElement).value).toBe(
      jobRef
    );
    expect(
      (screen.getByLabelText("operation_ref") as HTMLInputElement).value
    ).toBe(operationRef);
    expect(signSigningMaterial).not.toHaveBeenCalled();
    expect(runJobCreate).not.toHaveBeenCalled();
  });

  it("keeps the generated Job reference valid and read-only", async () => {
    const user = userEvent.setup();
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} />);

    await enterReadyCredential(user);
    const input = screen.getByLabelText("job_ref") as HTMLInputElement;
    expect(input.readOnly).toBe(true);
    expect(input.value).toMatch(/^job:[0-9a-f]{32}$/);
    fireEvent.change(input, { target: { value: "" } });
    expect(input.value).toMatch(/^job:[0-9a-f]{32}$/);
  });

  it("surfaces the specification-envelope budget without exposing implementation detail", async () => {
    const user = userEvent.setup();
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} />);

    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    fireEvent.change(screen.getByLabelText("Analysis input (JSON for the current API)"), {
      target: { value: JSON.stringify({ payload: "x".repeat(65536) }) }
    });
    await user.click(screen.getByRole("button", { name: "Create job" }));

    await waitFor(() => {
      expect(
        screen.getByText(
          "Job-create specification exceeds the API contract canonical envelope budget."
        )
      ).toBeTruthy();
    });
  });

  it("cancels preparation before handoff without consuming submission identity", async () => {
    const user = userEvent.setup();
    let finishSigning: (() => void) | undefined;
    const signSigningMaterial = vi.fn<typeof signRfc9421SigningMaterial>(signRfc9421SigningMaterial);
    const runJobCreate = vi.fn();
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ signSigningMaterial, runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    const jobRef = (screen.getByLabelText("job_ref") as HTMLInputElement).value;
    const operationRef = (
      screen.getByLabelText("operation_ref") as HTMLInputElement
    ).value;
    signSigningMaterial.mockImplementationOnce(
      async (credential, material) =>
        new Promise((resolve) => {
          finishSigning = () => {
            void signRfc9421SigningMaterial(credential, material).then(resolve);
          };
        })
    );

    await user.click(screen.getByRole("button", { name: "Create job" }));
    expect(
      screen.getByRole("button", { name: "Preparing secure submission" })
    ).toBeTruthy();
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Cancel preparation" })
    );
    expect(runJobCreate).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Cancel preparation" }));

    expect(screen.getByText("Preparation cancelled. Nothing was sent.")).toBeTruthy();
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Create job" })
    );
    expect((screen.getByLabelText("job_ref") as HTMLInputElement).value).toBe(jobRef);
    expect((screen.getByLabelText("operation_ref") as HTMLInputElement).value)
      .toBe(operationRef);
    finishSigning?.();
    await Promise.resolve();
    expect(runJobCreate).not.toHaveBeenCalled();
  });

  it("requires exact recovery before starting a fresh submission", async () => {
    const user = userEvent.setup();
    vi.mocked(createJobCreateOperationRef)
      .mockReturnValueOnce(testOperationRef("operation:one"))
      .mockReturnValueOnce(testOperationRef("operation:two"));
    const runJobCreate = vi
      .fn<(_request: SignedJobCreateRequest) => Promise<JobCreateResult>>()
      .mockResolvedValueOnce({
        status: "unconfirmed",
        cause: "network-error",
        message: "Job-create outcome is unknown."
      })
      .mockResolvedValueOnce({
        status: "committed",
        httpStatus: 200,
        response: validJobCreateResponse({ replayed: true })
      });
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    const operationRef = screen.getByLabelText("operation_ref") as HTMLInputElement;
    expect(operationRef.readOnly).toBe(true);
    expect(operationRef.value).toBe("operation:one");
    const firstJobRef = (screen.getByLabelText("job_ref") as HTMLInputElement).value;
    expect(
      (screen.getByText("Advanced submission identity").parentElement as HTMLDetailsElement)
        .open
    ).toBe(false);

    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Create job" }));
    await waitFor(() => {
      expect(runJobCreate).toHaveBeenCalledOnce();
    });
    const retryButton = screen.getByRole("button", { name: "Retry same submission" });
    expect(retryButton).toBeTruthy();
    expect(screen.getByText(
      /Exact retry details exist only in this tab/
    )).toBeTruthy();
    const guardedUnload = new Event("beforeunload", { cancelable: true });
    expect(window.dispatchEvent(guardedUnload)).toBe(false);
    expect(guardedUnload.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(retryButton);
    expect(
      screen.getByText(/The Job may already exist/)
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Start a different submission" })
    ).toBeNull();
    expect(
      (screen.getByRole("button", { name: "Replace" }) as HTMLButtonElement)
        .disabled
    ).toBe(false);
    expect(
      (screen.getByRole("button", { name: "Forget" }) as HTMLButtonElement)
        .disabled
    ).toBe(false);
    expect(
      screen.queryByText(
        "Finish or resolve the current signed mutation before replacing this credential."
      )
    ).toBeNull();
    expect((screen.getByLabelText("Project") as HTMLSelectElement).disabled)
      .toBe(true);
    expect((screen.getByLabelText("Analysis kind") as HTMLSelectElement).disabled)
      .toBe(true);
    const frozenJobRef = screen.getByLabelText("job_ref") as HTMLInputElement;
    const frozenSpecification = screen.getByLabelText(
      "Analysis input (JSON for the current API)"
    ) as HTMLTextAreaElement;
    expect(frozenJobRef.disabled).toBe(false);
    expect(frozenJobRef.readOnly).toBe(true);
    expect(frozenSpecification.disabled).toBe(false);
    expect(frozenSpecification.readOnly).toBe(true);

    const firstRequest = runJobCreate.mock.calls[0]?.[0];
    await user.click(screen.getByRole("button", { name: "Retry same submission" }));
    await waitFor(() => {
      expect(runJobCreate).toHaveBeenCalledTimes(2);
      expect(
        screen.getAllByText("Already submitted (200): job:one").length
      ).toBeGreaterThan(0);
    });
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Start new submission" })
    );
    expect(runJobCreate.mock.calls[1]?.[0].signedRequest).toMatchObject({
      body: firstRequest?.signedRequest.body
    });
    expect(
      screen.queryByLabelText("Unresolved Job submission evidence")
    ).toBeNull();
    expect(screen.queryByText(
      /Exact retry details exist only in this tab/
    )).toBeNull();
    const safeUnload = new Event("beforeunload", { cancelable: true });
    expect(window.dispatchEvent(safeUnload)).toBe(true);
    expect(safeUnload.defaultPrevented).toBe(false);
    expect(operationRef.value).toBe("operation:one");

    await user.click(screen.getByRole("button", { name: "Start new submission" }));
    expect(operationRef.value).toBe("operation:two");
    expect((screen.getByLabelText("job_ref") as HTMLInputElement).value).toMatch(/^job:[0-9a-f]{32}$/);
    expect((screen.getByLabelText("job_ref") as HTMLInputElement).value).not.toBe(firstJobRef);
    expect(
      (screen.getByLabelText("Project") as HTMLSelectElement).value
    ).toBe("project:alpha");
    expect(
      (screen.getByLabelText("Analysis kind") as HTMLSelectElement).value
    ).toBe("nmr");
    expect((screen.getByLabelText("Analysis input (JSON for the current API)") as HTMLTextAreaElement).value)
      .toBe(JSON.stringify({ charge: 0, basis: "sto-3g" }));
    const createNext = screen.getByRole("button", { name: "Create job" });
    expect(createNext).toBeTruthy();
    expect(document.activeElement).toBe(createNext);
  });

  it("guards recovery before handing off a Job-create request", async () => {
    const user = userEvent.setup();
    let handoffWasGuarded = false;
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => {
      const unload = new Event("beforeunload", { cancelable: true });
      handoffWasGuarded = !window.dispatchEvent(unload) && unload.defaultPrevented;
      return {
        status: "committed",
        httpStatus: 201,
        response: validJobCreateResponse()
      };
    });
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Create job" }));

    await waitFor(() => expect(runJobCreate).toHaveBeenCalledOnce());
    expect(handoffWasGuarded).toBe(true);
    await waitFor(() => {
      expect(screen.getAllByText("Submitted (201): job:one").length)
        .toBeGreaterThan(0);
    });
    const settledUnload = new Event("beforeunload", { cancelable: true });
    expect(window.dispatchEvent(settledUnload)).toBe(true);
    expect(settledUnload.defaultPrevented).toBe(false);
  });

  it("keeps a port failure unconfirmed and retries the same prepared request", async () => {
    const user = userEvent.setup();
    const runJobCreate = vi
      .fn<(_request: SignedJobCreateRequest) => Promise<JobCreateResult>>()
      .mockRejectedValueOnce(new Error("opaque port failure"))
      .mockResolvedValueOnce({
        status: "committed",
        httpStatus: 200,
        response: validJobCreateResponse({ replayed: true })
      });
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Create job" }));
    const firstRequest = runJobCreate.mock.calls[0]?.[0];
    await screen.findByRole("button", { name: "Retry same submission" });
    expect(
      screen.getByText(
        "The API did not confirm whether this job was accepted. Retry the same submission."
      )
    ).toBeTruthy();
    const details = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    expect(details.value).toContain(
      '"cause": "port-failure"'
    );
    expect(details.value).toContain(
      '"message": "The Job-create request was handed off, but the client port did not return an outcome."'
    );

    await user.click(screen.getByRole("button", { name: "Retry same submission" }));
    await waitFor(() => expect(runJobCreate).toHaveBeenCalledTimes(2));
    expect(runJobCreate.mock.calls[1]?.[0].signedRequest).toMatchObject({
      url: firstRequest?.signedRequest.url,
      body: firstRequest?.signedRequest.body
    });
  });

  it("preserves unconfirmed recovery when retry signing fails", async () => {
    const user = userEvent.setup();
    const signSigningMaterial = vi.fn<typeof signRfc9421SigningMaterial>(signRfc9421SigningMaterial);
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "unconfirmed",
      cause: "unconfirmed-response",
      httpStatus: 503,
      problem: {
        status: 503,
        title: "Service unavailable",
        requestId: "request:job-create-503"
      },
      problemSource: "problem-json",
      message:
        "The API returned a server error before acceptance could be confirmed. The job may still have been accepted."
    }));
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ signSigningMaterial, runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Create job" }));
    await screen.findByRole("button", { name: "Retry same submission" });
    expect(
      (screen.getByLabelText("Request and response details") as HTMLTextAreaElement)
        .value
    ).toContain('"summary": "Service unavailable"');
    expect(
      (screen.getByLabelText("Request and response details") as HTMLTextAreaElement)
        .value
    ).toContain('"requestId": "request:job-create-503"');
    signSigningMaterial.mockRejectedValueOnce(new Error("retry signer failed"));

    await user.click(screen.getByRole("button", { name: "Retry same submission" }));
    await waitFor(() => {
      expect(
        screen.getByText(
          "Job create could not be signed. The earlier submission is still unconfirmed."
        )
      ).toBeTruthy();
    });
    expect(runJobCreate).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "Retry same submission" })).toBeTruthy();
    expect(
      (screen.getByLabelText("Unresolved Job submission evidence") as HTMLTextAreaElement)
        .value
    ).toContain('"requestId": "request:job-create-503"');
    const frozenSpecification = screen.getByLabelText(
      "Analysis input (JSON for the current API)"
    ) as HTMLTextAreaElement;
    expect(frozenSpecification.disabled).toBe(false);
    expect(frozenSpecification.readOnly).toBe(true);
  });

  it("preserves prior response evidence when retry preparation is cancelled", async () => {
    const user = userEvent.setup();
    const signSigningMaterial = vi.fn<typeof signRfc9421SigningMaterial>(signRfc9421SigningMaterial);
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "unconfirmed",
      cause: "unconfirmed-response",
      httpStatus: 503,
      problem: {
        status: 503,
        title: "Service unavailable",
        requestId: "request:retry-cancel"
      },
      problemSource: "problem-json",
      message: "The API did not confirm acceptance."
    }));
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ signSigningMaterial, runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Create job" }));
    await screen.findByRole("button", { name: "Retry same submission" });
    const details = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    expect(details.value).toContain('"requestId": "request:retry-cancel"');
    signSigningMaterial.mockImplementationOnce(() => new Promise<never>(() => {}));

    await user.click(screen.getByRole("button", { name: "Retry same submission" }));
    const cancel = screen.getByRole("button", {
      name: "Cancel retry preparation"
    });
    expect(document.activeElement).toBe(cancel);
    await user.click(cancel);

    expect(screen.getByText(/Retry preparation cancelled\./)).toBeTruthy();
    expect((screen.getByLabelText(
      "Unresolved Job submission evidence"
    ) as HTMLTextAreaElement).value).toContain(
      '"requestId": "request:retry-cancel"'
    );
    expect(runJobCreate).toHaveBeenCalledOnce();
  });

  it("keeps unresolved mutation evidence beside unrelated diagnostics", async () => {
    const user = userEvent.setup();
    const signSigningMaterial = vi.fn<typeof signRfc9421SigningMaterial>(signRfc9421SigningMaterial);
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "unconfirmed",
      cause: "network-error",
      message: "The API did not confirm acceptance."
    }));
    const runAuthenticationVerification = vi.fn(async (): Promise<AuthenticationVerificationResult> => ({
      status: "success",
      httpStatus: 204
    }));
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ signSigningMaterial, runJobCreate, runAuthenticationVerification }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Create job" }));
    await screen.findByRole("button", { name: "Retry same submission" });
    await user.click(screen.getByRole("button", { name: "Verify API authentication" }));
    await waitFor(() => {
      expect(
        (screen.getByLabelText("Request and response details") as HTMLTextAreaElement)
          .value
      ).toContain('"owner": "authentication-verification"');
    });
    const retained = screen.getByLabelText(
      "Unresolved Job submission evidence"
    ) as HTMLTextAreaElement;
    expect(retained.value).toContain('"owner": "job-create"');
    expect(retained.value).toContain('"cause": "network-error"');
    signSigningMaterial.mockImplementationOnce(() => new Promise<never>(() => {}));

    await user.click(screen.getByRole("button", { name: "Retry same submission" }));

    expect(
      (screen.getByLabelText("Request and response details") as HTMLTextAreaElement)
        .value
    ).toBe("The current action has not produced signed request details.");
    expect(
      (screen.getByLabelText(
        "Unresolved Job submission evidence"
      ) as HTMLTextAreaElement).value
    ).toContain('"cause": "network-error"');
  });

  it("keeps an earlier submission unconfirmed when its exact retry is rejected", async () => {
    const user = userEvent.setup();
    const runJobCreate = vi
      .fn<() => Promise<JobCreateResult>>()
      .mockResolvedValueOnce({
        status: "unconfirmed",
        cause: "network-error",
        message: "The API did not confirm acceptance."
      })
      .mockResolvedValueOnce({
        status: "rejected",
        httpStatus: 403,
        problem: { status: 403, title: "Different principal" },
        problemSource: "problem-json"
      });
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobCreate
    }} />);
    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    const jobRef = (screen.getByLabelText("job_ref") as HTMLInputElement).value;
    const operationRef = (
      screen.getByLabelText("operation_ref") as HTMLInputElement
    ).value;

    await user.click(screen.getByRole("button", { name: "Create job" }));
    await screen.findByRole("button", {
      name: "Retry same submission"
    });
    expect((screen.getByRole("button", { name: "Replace" }) as HTMLButtonElement).disabled)
      .toBe(false);
    await replaceCredential(user);
    expect((screen.getByLabelText("job_ref") as HTMLInputElement).value)
      .toBe(jobRef);
    expect((screen.getByLabelText("operation_ref") as HTMLInputElement).value)
      .toBe(operationRef);
    await user.click(screen.getByRole("button", {
      name: "Retry same submission"
    }));

    await screen.findByText(
      /The retry was not accepted \(403\): Different principal.*earlier submission is still unconfirmed/
    );
    expect(screen.getByRole("button", { name: "Retry same submission" }))
      .toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try same submission again" }))
      .toBeNull();
    expect((screen.getByLabelText("job_ref") as HTMLInputElement).value)
      .toBe(jobRef);
    expect((screen.getByLabelText("operation_ref") as HTMLInputElement).value)
      .toBe(operationRef);
    expect((screen.getByRole("button", { name: "Replace" }) as HTMLButtonElement).disabled)
      .toBe(false);
    const retained = screen.getByLabelText(
      "Unresolved Job submission evidence"
    ) as HTMLTextAreaElement;
    expect(retained.value).toContain('"cause": "network-error"');
    const latest = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    expect(latest.value).toContain('"status": 403');
    expect(latest.value).toContain('"summary": "Different principal"');
  });

  it("requires the original principal to retry an unconfirmed submission", async () => {
    const user = userEvent.setup();
    let importCount = 0;
    const importClientSigningJson = vi.fn(async (jsonText: string) => {
      const imported = await importClientSigningJsonImpl(jsonText);
      importCount += 1;
      return importCount === 2
        ? {
            ...imported,
            credentialId: "credential:nmr-run-ed25519",
            principalRef: testPrincipalRef("principal:nmr-run"),
            publicKeyFingerprint: `sha256:${"f".repeat(64)}`
          }
        : imported;
    });
    const runJobCreate = vi
      .fn<(request: { expectedActorRef: string }) => Promise<JobCreateResult>>()
      .mockResolvedValueOnce({
        status: "unconfirmed",
        cause: "network-error",
        message: "The response was lost."
      })
      .mockResolvedValueOnce({
        status: "committed",
        httpStatus: 200,
        response: validJobCreateResponse({ replayed: true })
      });
    const runJobRead = vi.fn();
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      importClientSigningJson,
      runJobCreate,
      runJobRead
    }} />);
    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Create job" }));
    await screen.findByRole("button", { name: "Retry same submission" });
    const evidenceBeforeReplacement = (
      screen.getByLabelText("Request and response details") as HTMLTextAreaElement
    ).value;

    await replaceCredential(user);

    const blockedRetry = screen.getByRole("button", {
      name: "Retry same submission"
    }) as HTMLButtonElement;
    const blockedObservation = screen.getByRole("button", {
      name: "Check Job reference"
    }) as HTMLButtonElement;
    expect(blockedRetry.disabled).toBe(true);
    expect(blockedObservation.disabled).toBe(true);
    expect(screen.getByText(/signed as principal:nmr-dev/)).toBeTruthy();
    expect((
      screen.getByLabelText("Request and response details") as HTMLTextAreaElement
    ).value).toBe(evidenceBeforeReplacement);
    await user.click(blockedRetry);
    blockedObservation.removeAttribute("disabled");
    fireEvent.click(blockedObservation);
    expect(runJobCreate).toHaveBeenCalledOnce();
    expect(runJobRead).not.toHaveBeenCalled();

    await replaceCredential(user);
    await user.click(screen.getByRole("button", {
      name: "Retry same submission"
    }));
    await waitFor(() => expect(runJobCreate).toHaveBeenCalledTimes(2));
    expect(runJobCreate.mock.calls.map(([request]) => request.expectedActorRef))
      .toEqual(["principal:nmr-dev", "principal:nmr-dev"]);
  });

  it("rotates operation identity before editing a completed problem attempt", async () => {
    const user = userEvent.setup();
    vi.mocked(createJobCreateOperationRef)
      .mockReturnValueOnce(testOperationRef("operation:one"))
      .mockReturnValueOnce(testOperationRef("operation:two"));
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "rejected",
      httpStatus: 409,
      problem: { status: 409, title: "Operation fingerprint conflict" },
      problemSource: "problem-json"
    }));
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    const firstJobRef = (screen.getByLabelText("job_ref") as HTMLInputElement).value;
    await user.click(screen.getByRole("button", { name: "Create job" }));
    await waitFor(() => {
      expect(
        screen.getByText("Not accepted (409): Operation fingerprint conflict")
      ).toBeTruthy();
    });
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Try same submission again" })
    );

    fireEvent.change(screen.getByLabelText("Analysis input (JSON for the current API)"), {
      target: { value: JSON.stringify({ charge: 1 }) }
    });

    expect((screen.getByLabelText("operation_ref") as HTMLInputElement).value)
      .toBe("operation:two");
    expect((screen.getByLabelText("job_ref") as HTMLInputElement).value).not.toBe(firstJobRef);
    expect(screen.getByText("Create not run")).toBeTruthy();
  });

  it("rotates a rejected identity when the signing credential changes", async () => {
    const user = userEvent.setup();
    vi.mocked(createJobCreateOperationRef)
      .mockReturnValueOnce(testOperationRef("operation:one"))
      .mockReturnValueOnce(testOperationRef("operation:two"));
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "rejected",
      httpStatus: 409,
      problem: { status: 409, title: "Operation fingerprint conflict" },
      problemSource: "problem-json"
    }));
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    const firstJobRef = (screen.getByLabelText("job_ref") as HTMLInputElement).value;
    await user.click(screen.getByRole("button", { name: "Create job" }));
    await screen.findByRole("button", { name: "Try same submission again" });

    await replaceCredential(user);

    expect((screen.getByLabelText("operation_ref") as HTMLInputElement).value)
      .toBe("operation:two");
    expect((screen.getByLabelText("job_ref") as HTMLInputElement).value)
      .not.toBe(firstJobRef);
    expect(screen.queryByRole("button", { name: "Try same submission again" }))
      .toBeNull();
  });

  it("blocks an unconfirmed retry while the API origin differs", async () => {
    const user = userEvent.setup();
    const runJobCreate = vi
      .fn<(_request: SignedJobCreateRequest) => Promise<JobCreateResult>>()
      .mockResolvedValueOnce({
        status: "unconfirmed",
        cause: "network-error",
        message: "The API did not confirm acceptance."
      })
      .mockResolvedValueOnce({
        status: "committed",
        httpStatus: 200,
        response: validJobCreateResponse({ replayed: true })
      });
    const runJobRead = vi.fn();
    const { rerender } = render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runJobCreate, runJobRead }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Create job" }));
    await screen.findByRole("button", { name: "Retry same submission" });
    const firstRequest = runJobCreate.mock.calls[0]?.[0];
    const details = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    expect(details.value).toContain('"cause": "network-error"');

    rerender(
      <NmrWorkspace
        runtimeConfig={{ nmrApiOrigin: "https://next-api.example.test" }}
        workspacePorts={{ runJobCreate, runJobRead }}
      />
    );
    await screen.findByText("Ready");
    const blockedRetry = screen.getByRole("button", {
      name: "Retry same submission"
    }) as HTMLButtonElement;
    expect(blockedRetry.disabled).toBe(true);
    const blockedObservation = screen.getByRole("button", {
      name: "Check Job reference"
    }) as HTMLButtonElement;
    expect(blockedObservation.disabled).toBe(true);
    expect(screen.getByText(
      "Restore https://api.example.test to check this Job reference."
    )).toBeTruthy();
    blockedObservation.removeAttribute("disabled");
    fireEvent.click(blockedObservation);
    expect(runJobRead).not.toHaveBeenCalled();
    expect(
      screen.getByText(
        "This submission targets a different API origin. Restore https://api.example.test to retry the preserved submission."
      )
    ).toBeTruthy();
    expect(document.activeElement).toBe(
      screen.getByText(
        "This submission targets a different API origin. Restore https://api.example.test to retry the preserved submission."
      )
    );
    expect(screen.queryByRole("button", { name: "Load projects" })).toBeNull();
    expect(screen.getByText("Submission being recovered")).toBeTruthy();
    expect(details.value).toContain('"cause": "network-error"');
    expect(
      within(screen.getByRole("region", { name: "Create job" })).getByText(
        "project:alpha"
      )
    ).toBeTruthy();
    expect(runJobCreate).toHaveBeenCalledOnce();
    await user.click(screen.getByRole("button", {
      name: "Stop tracking submission"
    }));
    expect((screen.getByRole("button", {
      name: "Resume same submission"
    }) as HTMLButtonElement).disabled).toBe(true);
    const startDifferent = screen.getByRole("button", {
      name: "Start different submission"
    });
    expect((startDifferent as HTMLButtonElement).disabled).toBe(false);
    expect(document.activeElement).toBe(startDifferent);
    const warning = screen.getByText(/The earlier Job may already exist/);
    expect(warning.getAttribute("role")).toBe("alert");
    expect(startDifferent.getAttribute("aria-describedby")).toBe(warning.id);
    expect(screen.getByText(/or start a different submission here/)).toBeTruthy();

    rerender(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runJobCreate, runJobRead }}
      />
    );
    await screen.findByText("Ready");
    expect((screen.getByRole("button", {
      name: "Check Job reference"
    }) as HTMLButtonElement).disabled).toBe(false);
    await user.click(screen.getByRole("button", {
      name: "Resume same submission"
    }));
    const restoredRetry = screen.getByRole("button", {
      name: "Retry same submission"
    }) as HTMLButtonElement;
    expect(restoredRetry.disabled).toBe(false);
    expect(screen.getByText("The API did not confirm acceptance.")).toBeTruthy();
    expect(details.value).toContain('"cause": "network-error"');
    await user.click(restoredRetry);
    await waitFor(() => expect(runJobCreate).toHaveBeenCalledTimes(2));
    expect(runJobCreate.mock.calls[1]?.[0].signedRequest).toMatchObject({
      url: firstRequest?.signedRequest.url,
      body: firstRequest?.signedRequest.body
    });
  });

  it("can abandon an unconfirmed submission while its origin is unavailable", async () => {
    const user = userEvent.setup();
    vi.mocked(createJobCreateOperationRef)
      .mockReturnValueOnce(testOperationRef("operation:one"))
      .mockReturnValueOnce(testOperationRef("operation:two"));
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "unconfirmed",
      cause: "network-error",
      message: "The API did not confirm acceptance."
    }));
    const { rerender } = render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runJobCreate }}
      />
    );
    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    const originalJobRef = (
      screen.getByLabelText("job_ref") as HTMLInputElement
    ).value;
    await user.click(screen.getByRole("button", { name: "Create job" }));
    await screen.findByRole("button", { name: "Retry same submission" });

    rerender(
      <NmrWorkspace
        runtimeConfig={{ nmrApiOrigin: "https://next-api.example.test" }}
        workspacePorts={{ runJobCreate }}
      />
    );
    await screen.findByText("Ready");
    await user.click(screen.getByRole("button", {
      name: "Stop tracking submission"
    }));
    await user.click(screen.getByRole("button", {
      name: "Start different submission"
    }));

    expect((screen.getByLabelText("job_ref") as HTMLInputElement).value)
      .not.toBe(originalJobRef);
    expect((screen.getByLabelText("operation_ref") as HTMLInputElement).value)
      .toBe("operation:two");
    const specification = screen.getByLabelText(
      "Analysis input (JSON for the current API)"
    ) as HTMLTextAreaElement;
    expect(specification.readOnly).toBe(false);
    expect(document.activeElement).toBe(specification);
    expect(screen.getByRole("button", { name: "Create job" })
      .getAttribute("aria-disabled")).toBe("true");
    expect(screen.queryByLabelText(
      "Unresolved Job submission evidence"
    )).toBeNull();
    expect((screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement).value).toBe(
      "The current action has not produced signed request details."
    );
  });

  it("resolves an unconfirmed submission from an exact fresh Job observation", async () => {
    const user = userEvent.setup();
    const host = document.createElement("div");
    document.body.append(host);
    const commits: Array<{
      observed: boolean;
      unresolved: boolean;
      latestEvidence: boolean;
      recoveryWarning: boolean;
      recoveryAction: boolean;
    }> = [];
    const onRender: ProfilerOnRenderCallback = () => {
      const text = host.textContent ?? "";
      commits.push({
        observed: text.includes("The original create receipt was not recovered."),
        unresolved: [...host.querySelectorAll("label")].some(
          (label) => label.querySelector("span")?.textContent ===
            "Unresolved Job submission evidence"
        ),
        latestEvidence: [...host.querySelectorAll("label")].some(
          (label) => label.querySelector("span")?.textContent ===
            "Latest Job submission attempt details"
        ),
        recoveryWarning: text.includes(
          "Exact retry details exist only in this tab."
        ),
        recoveryAction:
          text.includes("Check Job reference") ||
          text.includes("Retry same submission") ||
          text.includes("Stop tracking submission")
      });
    };
    const specification = { charge: 0, basis: "sto-3g" };
    let observedJob: JobListItem | undefined;
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "unconfirmed",
      cause: "network-error",
      message: "The API did not confirm acceptance."
    }));
    const runJobRead = vi.fn(async (): Promise<JobReadResult> => ({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: JOB_READ_RESPONSE_SCHEMA_ID,
        job: observedJob!
      }
    }));
    render(
      <Profiler id="job-create-runtime" onRender={onRender}>
        <NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
          runJobCreate,
          runJobRead
        }} />
      </Profiler>,
      { container: host }
    );
    await enterReadyCredential(user);
    await enterJobCreateForm(user, JSON.stringify(specification));
    const jobRef = (screen.getByLabelText("job_ref") as HTMLInputElement).value;
    const fingerprints = await jobCreateFingerprints({
      jobRef: requireJobRef("generated Job reference", jobRef),
      operationRef: testOperationRef("operation:one"),
      projectRef: testProjectRef("project:alpha"),
      analysisKindRef: testAnalysisKindRef("nmr"),
      description: requireJobDescription(
        "test Job description",
        "Proton reference calculation"
      ),
      specification: parseJobSpecificationJson(JSON.stringify(specification))
    });
    observedJob = {
      ...jobItem(jobRef),
      actorRef: testPrincipalRef("principal:nmr-dev"),
      operationRef: testOperationRef("operation:one"),
      ...fingerprints
    };
    await user.click(screen.getByRole("button", { name: "Create job" }));
    await user.click(await screen.findByRole("button", {
      name: "Stop tracking submission"
    }));

    commits.length = 0;
    await user.click(screen.getByRole("button", {
      name: "Check Job reference"
    }));

    expect(runJobRead).toHaveBeenCalledWith(expect.objectContaining({
      signedRequest: expect.objectContaining({
        method: "GET",
        url: `https://api.example.test/v1/jobs/${jobRef}`
      })
    }));
    expect(await screen.findByRole("button", {
      name: "Start new submission"
    })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", {
      name: "Start new submission"
    }));
    expect(screen.getByText(/original create receipt was not recovered/)).toBeTruthy();
    expect(screen.queryByLabelText(
      "Unresolved Job submission evidence"
    )).toBeNull();
    expect(screen.getByText("Job list not run.")).toBeTruthy();
    expect((screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement).value).not.toContain(jobRef);
    const observedCommits = commits.filter((commit) => commit.observed);
    expect(observedCommits.length).toBeGreaterThan(0);
    expect(observedCommits.every((commit) => !commit.unresolved)).toBe(true);
    expect(observedCommits.every((commit) => commit.latestEvidence)).toBe(true);
    expect(observedCommits.every((commit) => !commit.recoveryWarning)).toBe(true);
    expect(observedCommits.every((commit) => !commit.recoveryAction)).toBe(true);
  });

  it("keeps a successful Job-read diagnostic when local recovery fails", async () => {
    const user = userEvent.setup();
    let observedJob: JobListItem | undefined;
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "unconfirmed",
      cause: "network-error",
      message: "The API did not confirm acceptance."
    }));
    const runJobRead = vi.fn(async (): Promise<JobReadResult> => ({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: JOB_READ_RESPONSE_SCHEMA_ID,
        job: observedJob!
      }
    }));
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobCreate,
      runJobRead
    }} />);
    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    const jobRef = (screen.getByLabelText("job_ref") as HTMLInputElement).value;
    observedJob = {
      ...jobItem(jobRef),
      actorRef: testPrincipalRef("principal:nmr-dev"),
      operationRef: testOperationRef("operation:one")
    };
    await user.click(screen.getByRole("button", { name: "Create job" }));
    await screen.findByRole("button", { name: "Check Job reference" });
    vi.spyOn(globalThis.crypto.subtle, "digest").mockRejectedValueOnce(
      new DOMException("Digest unavailable", "NotSupportedError")
    );

    await user.click(screen.getByRole("button", { name: "Check Job reference" }));

    expect(await screen.findByText("Job reference could not be checked."))
      .toBeTruthy();
    const details = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    expect(details.value).toContain('"owner": "job-create-observation"');
    expect(details.value).toContain('"status": 200');
    expect(details.value).not.toContain('"cause": "response-processing"');
  });

  it.each([403, 404] as const)(
    "keeps submission acceptance uncertain when Job observation returns %i",
    async (httpStatus) => {
      const user = userEvent.setup();
      const log = vi.spyOn(console, "log").mockImplementation(() => {});
      const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
        status: "unconfirmed",
        cause: "network-error",
        message: "The API did not confirm acceptance."
      }));
      const runJobRead = vi.fn(async (): Promise<JobReadResult> => ({
        status: "problem",
        httpStatus,
        problem: { status: httpStatus, title: "Job not visible" },
        problemSource: "problem-json"
      }));
      render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
        runJobCreate,
        runJobRead
      }} />);
      await enterReadyCredential(user);
      await toggleVerboseLogging(user);
      await enterJobCreateForm(user);
      await user.click(screen.getByRole("button", { name: "Create job" }));

      await user.click(await screen.findByRole("button", {
        name: "Check Job reference"
      }));

      expect(await screen.findByText(
        `No Job is visible for this reference (${httpStatus}). ` +
          "That does not confirm whether the submission was accepted."
      )).toBeTruthy();
      expect(screen.getByRole("button", { name: "Retry same submission" }))
        .toBeTruthy();
      expect(screen.queryByRole("button", { name: "Start new submission" }))
        .toBeNull();
      expect(screen.getByLabelText("Unresolved Job submission evidence"))
        .toBeTruthy();
      expect(log).toHaveBeenCalledWith(
        "[nmr-gui] job-create-observation",
        expect.objectContaining({ status: httpStatus })
      );
      expect(document.activeElement).toBe(screen.getByRole("button", {
        name: "Check Job reference"
      }));
    }
  );

  it("admits only one current Job-reference observation command", async () => {
    const user = userEvent.setup();
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "unconfirmed",
      cause: "network-error",
      message: "The API did not confirm acceptance."
    }));
    const runJobRead = vi.fn(
      () => new Promise<JobReadResult>(() => {})
    );
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobCreate,
      runJobRead
    }} />);
    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Create job" }));
    await user.click(await screen.findByRole("button", {
      name: "Stop tracking submission"
    }));
    const check = screen.getByRole("button", { name: "Check Job reference" });

    fireEvent.click(check);
    fireEvent.click(check);

    await waitFor(() => expect(runJobRead).toHaveBeenCalledOnce());
  });

  it("abandons an in-flight exact observation when starting a different submission", async () => {
    const user = userEvent.setup();
    let observationSignal!: AbortSignal;
    let finishObservation!: (result: JobReadResult) => void;
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "unconfirmed",
      cause: "network-error",
      message: "The API did not confirm acceptance."
    }));
    const runJobRead = vi.fn((request: SignedJobReadRequest) => {
      observationSignal = request.signal;
      return new Promise<JobReadResult>((resolve) => {
        finishObservation = resolve;
      });
    });
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobCreate,
      runJobRead
    }} />);
    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    const originalJobRef = (
      screen.getByLabelText("job_ref") as HTMLInputElement
    ).value;
    await user.click(screen.getByRole("button", { name: "Create job" }));
    await user.click(await screen.findByRole("button", {
      name: "Stop tracking submission"
    }));
    await user.click(screen.getByRole("button", {
      name: "Check Job reference"
    }));
    await waitFor(() => expect(runJobRead).toHaveBeenCalledOnce());

    await user.click(screen.getByRole("button", {
      name: "Start different submission"
    }));

    expect(observationSignal.aborted).toBe(true);
    expect((screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement).value).toBe(
      "The current action has not produced signed request details."
    );
    expect((screen.getByLabelText("job_ref") as HTMLInputElement).value)
      .not.toBe(originalJobRef);
    await act(async () => {
      finishObservation({
        status: "success",
        httpStatus: 200,
        response: {
          schemaId: JOB_READ_RESPONSE_SCHEMA_ID,
          job: jobItem(originalJobRef)
        }
      });
      await Promise.resolve();
    });
    expect(screen.getByRole("button", { name: "Create job" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Start new submission" }))
      .toBeNull();
  });

  it("lets an exact retry supersede an in-flight observation", async () => {
    const user = userEvent.setup();
    let observationSignal!: AbortSignal;
    let finishObservation!: (result: JobReadResult) => void;
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "unconfirmed",
      cause: "network-error",
      message: "The API did not confirm acceptance."
    }));
    const runJobRead = vi.fn((request: SignedJobReadRequest) => {
      observationSignal = request.signal;
      return new Promise<JobReadResult>((resolve) => {
        finishObservation = resolve;
      });
    });
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobCreate,
      runJobRead
    }} />);
    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    const jobRef = (screen.getByLabelText("job_ref") as HTMLInputElement).value;
    await user.click(screen.getByRole("button", { name: "Create job" }));
    await user.click(await screen.findByRole("button", {
      name: "Check Job reference"
    }));
    await waitFor(() => expect(runJobRead).toHaveBeenCalledOnce());
    const checking = screen.getByRole("button", {
      name: "Checking Job reference"
    });
    const statusId = checking.getAttribute("aria-describedby");
    expect(statusId).toBe("job-create-observation-status");
    const observationStatus = document.getElementById(statusId!);
    expect(observationStatus?.getAttribute("role")).toBe("status");
    expect(observationStatus?.textContent).toBe(
      "Checking the preserved Job reference without resubmitting."
    );

    await user.click(screen.getByRole("button", {
      name: "Retry same submission"
    }));

    expect(observationSignal.aborted).toBe(true);
    await waitFor(() => expect(runJobCreate).toHaveBeenCalledTimes(2));
    await act(async () => {
      finishObservation({
        status: "success",
        httpStatus: 200,
        response: {
          schemaId: JOB_READ_RESPONSE_SCHEMA_ID,
          job: jobItem(jobRef)
        }
      });
      await Promise.resolve();
    });
    expect(screen.getByRole("button", { name: "Retry same submission" }))
      .toBeTruthy();
    expect(screen.queryByRole("button", { name: "Start new submission" }))
      .toBeNull();
  });

  it("keeps an exact observation alive across tracking presentation changes", async () => {
    const user = userEvent.setup();
    let observationSignal!: AbortSignal;
    let finishObservation!: (result: JobReadResult) => void;
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "unconfirmed",
      cause: "network-error",
      message: "The API did not confirm acceptance."
    }));
    const runJobRead = vi.fn((request: SignedJobReadRequest) => {
      observationSignal = request.signal;
      return new Promise<JobReadResult>((resolve) => {
        finishObservation = resolve;
      });
    });
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobCreate,
      runJobRead
    }} />);
    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Create job" }));
    await user.click(await screen.findByRole("button", {
      name: "Check Job reference"
    }));
    await waitFor(() => expect(runJobRead).toHaveBeenCalledOnce());

    await user.click(screen.getByRole("button", {
      name: "Stop tracking submission"
    }));
    await user.click(screen.getByRole("button", {
      name: "Resume same submission"
    }));

    expect(observationSignal.aborted).toBe(false);
    await act(async () => {
      finishObservation({
        status: "problem",
        httpStatus: 404,
        problem: { status: 404, title: "Job not visible" },
        problemSource: "problem-json"
      });
      await Promise.resolve();
    });
    expect(await screen.findByText(
      "No Job is visible for this reference (404). " +
        "That does not confirm whether the submission was accepted."
    )).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry same submission" }))
      .toBeTruthy();
  });

  it("blocks exact retry on an observed identity collision and offers a fresh identity", async () => {
    const user = userEvent.setup();
    vi.mocked(createJobCreateOperationRef)
      .mockReturnValueOnce(testOperationRef("operation:one"))
      .mockReturnValueOnce(testOperationRef("operation:two"));
    let conflictingJob: JobListItem | undefined;
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "unconfirmed",
      cause: "network-error",
      message: "The API did not confirm acceptance."
    }));
    const runJobRead = vi.fn(async (): Promise<JobReadResult> => ({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: JOB_READ_RESPONSE_SCHEMA_ID,
        job: conflictingJob!
      }
    }));
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobCreate,
      runJobRead
    }} />);
    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    const originalJobRef = (
      screen.getByLabelText("job_ref") as HTMLInputElement
    ).value;
    conflictingJob = {
      ...jobItem(originalJobRef),
      operationRef: testOperationRef("operation:different")
    };
    await user.click(screen.getByRole("button", { name: "Create job" }));
    await user.click(await screen.findByRole("button", {
      name: "Stop tracking submission"
    }));

    await user.click(screen.getByRole("button", {
      name: "Check Job reference"
    }));

    await screen.findByText(/Exact retry is unsafe/);
    const startDifferent = screen.getByRole("button", {
      name: "Start different submission"
    });
    expect(screen.queryByRole("button", {
      name: "Resume same submission"
    })).toBeNull();
    expect(screen.getByLabelText(
      "Unresolved Job submission evidence"
    )).toBeTruthy();

    await user.click(startDifferent);

    expect((screen.getByLabelText("job_ref") as HTMLInputElement).value)
      .not.toBe(originalJobRef);
    expect((screen.getByLabelText("operation_ref") as HTMLInputElement).value)
      .toBe("operation:two");
    const specification = screen.getByLabelText(
      "Analysis input (JSON for the current API)"
    ) as HTMLTextAreaElement;
    expect(document.activeElement).toBe(specification);
    expect(screen.queryByLabelText(
      "Unresolved Job submission evidence"
    )).toBeNull();
  });

  it("keeps an exact rejected retry independent of Project refresh", async () => {
    const user = userEvent.setup();
    let resolveRefresh: ((result: ProjectListResult) => void) | undefined;
    const runProjectList = vi
      .fn<() => Promise<ProjectListResult>>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: {
          schemaId: PROJECT_LIST_RESPONSE_SCHEMA_ID,
          projects: [{ projectRef: testProjectRef("project:alpha") }],
          nextCursor: null
        }
      })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveRefresh = resolve;
          })
      );
    const runJobCreate = vi
      .fn<(_request: SignedJobCreateRequest) => Promise<JobCreateResult>>()
      .mockResolvedValueOnce({
        status: "rejected",
        httpStatus: 409,
        problem: { status: 409, title: "Temporary conflict" },
        problemSource: "problem-json"
      })
      .mockResolvedValueOnce({
        status: "committed",
        httpStatus: 200,
        response: validJobCreateResponse({ replayed: true })
      });
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runProjectList, runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Create job" }));
    const retry = await screen.findByRole("button", {
      name: "Try same submission again"
    });
    const firstRequest = runJobCreate.mock.calls[0]?.[0];

    await user.click(screen.getByRole("button", { name: "Load projects" }));
    await waitFor(() => expect(runProjectList).toHaveBeenCalledTimes(2));
    expect((retry as HTMLButtonElement).disabled).toBe(false);
    await user.click(retry);
    await waitFor(() => expect(runJobCreate).toHaveBeenCalledTimes(2));
    expect(runJobCreate.mock.calls[1]?.[0].signedRequest).toMatchObject({
      url: firstRequest?.signedRequest.url,
      body: firstRequest?.signedRequest.body
    });

    resolveRefresh?.({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: PROJECT_LIST_RESPONSE_SCHEMA_ID,
        projects: [{ projectRef: testProjectRef("project:alpha") }],
        nextCursor: null
      }
    });
  });

  it("rotates rejected submission identity when refresh removes its project", async () => {
    const user = userEvent.setup();
    vi.mocked(createJobCreateOperationRef)
      .mockReturnValueOnce(testOperationRef("operation:one"))
      .mockReturnValueOnce(testOperationRef("operation:two"));
    let resolveRefresh: ((result: ProjectListResult) => void) | undefined;
    const runProjectList = vi
      .fn<() => Promise<ProjectListResult>>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: {
          schemaId: PROJECT_LIST_RESPONSE_SCHEMA_ID,
          projects: [{ projectRef: testProjectRef("project:alpha") }],
          nextCursor: null
        }
      })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveRefresh = resolve;
          })
      );
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "rejected",
      httpStatus: 409,
      problem: { status: 409, title: "Temporary conflict" },
      problemSource: "problem-json"
    }));
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runProjectList, runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    const firstJobRef = (screen.getByLabelText("job_ref") as HTMLInputElement)
      .value;
    await user.click(screen.getByRole("button", { name: "Create job" }));
    await screen.findByRole("button", { name: "Try same submission again" });
    await user.click(screen.getByRole("button", { name: "Load projects" }));

    resolveRefresh?.({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: PROJECT_LIST_RESPONSE_SCHEMA_ID,
        projects: [{ projectRef: testProjectRef("project:next") }],
        nextCursor: null
      }
    });

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Try same submission again" }))
        .toBeNull();
    });
    expect((screen.getByLabelText("Project") as HTMLSelectElement).value).toBe("");
    expect((screen.getByLabelText("operation_ref") as HTMLInputElement).value)
      .toBe("operation:two");
    expect((screen.getByLabelText("job_ref") as HTMLInputElement).value)
      .not.toBe(firstJobRef);
    expect(runJobCreate).toHaveBeenCalledOnce();
  });

  it("explains and clears the credential-replacement retry gate", async () => {
    const user = userEvent.setup();
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "rejected",
      httpStatus: 409,
      problem: { status: 409, title: "Temporary conflict" },
      problemSource: "problem-json"
    }));
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Create job" }));
    const retry = await screen.findByRole("button", {
      name: "Try same submission again"
    }) as HTMLButtonElement;
    await user.click(screen.getByRole("button", { name: "Replace" }));

    expect(retry.disabled).toBe(true);
    expect(
      screen.getByText(
        "Not accepted (409): Temporary conflict — Finish or cancel credential replacement before retrying."
      )
    ).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(retry.disabled).toBe(false);
    expect(screen.getByText("Not accepted (409): Temporary conflict")).toBeTruthy();
  });

  it("shows successful job-create responses without exposing request data", async () => {
    const user = userEvent.setup();
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "committed",
      httpStatus: 201,
      response: validJobCreateResponse()
    }));
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Create job" }));

    await waitFor(() => {
      expect(screen.getAllByText("Submitted (201): job:one").length).toBeGreaterThan(0);
    });
    expect(screen.getAllByText(
      "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
    ).length).toBeGreaterThan(0);
    const details = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    expect(details.value).toContain('"owner": "job-create"');
    expect(details.value).toContain('"Content-Type": "application/json"');
    expect(details.value).toContain('"Content-Digest": "[redacted]"');
    expect(details.value).not.toContain("specification");
    expect(details.value).not.toContain("charge");
  });

  it("invalidates an older Job list before selecting a newly created Job", async () => {
    const user = userEvent.setup();
    let jobListSignal: AbortSignal | undefined;
    let resolveJobList!: (result: JobListResult) => void;
    const runJobList = vi.fn(
      (request: SignedJobListRequest): Promise<JobListResult> => {
        jobListSignal = request.signal;
        return new Promise((resolve) => { resolveJobList = resolve; });
      }
    );
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "committed",
      httpStatus: 201,
      response: validJobCreateResponse()
    }));
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runJobList, runJobCreate }}
      />
    );
    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await waitFor(() => expect(runJobList).toHaveBeenCalledOnce());
    await user.click(screen.getByRole("button", { name: "Create job" }));

    await waitFor(() => expect(screen.getByText("Job list not run.")).toBeTruthy());
    expect(jobListSignal?.aborted).toBe(true);
    expect(screen.getByText("Selected Job:").parentElement?.textContent).toContain("job:one");
    expect(within(screen.getByRole("region", {
      name: "Selected Job details"
    })).getByDisplayValue("Proton reference calculation")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cancel Job" })).toBeTruthy();

    resolveJobList({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [])
    });
    await waitFor(() => expect(screen.getByText("Job list not run.")).toBeTruthy());
    expect(screen.getByText("Selected Job:").parentElement?.textContent).toContain("job:one");
  });

  it("reports a conflicting list identity for the selected created Job", async () => {
    const user = userEvent.setup();
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "committed",
      httpStatus: 201,
      response: validJobCreateResponse()
    }));
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [jobItem("job:one")])
    }));
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobCreate,
      runJobList
    }} />);
    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Create job" }));
    expect((await screen.findAllByText("Submitted (201): job:one")).length)
      .toBeGreaterThan(0);

    await user.click(screen.getByRole("button", { name: "List jobs" }));

    expect((await screen.findAllByText(
      /returned with conflicting identity details/
    )).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Cancel Job" })).toBeNull();
    const details = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    expect(details.value).toContain('"cause": "aggregation-conflict"');
  });

  it("rejects a listed Job claiming the selected created Job operation", async () => {
    const user = userEvent.setup();
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "committed",
      httpStatus: 201,
      response: validJobCreateResponse()
    }));
    const conflictingOwner = {
      ...jobItem("job:other"),
      operationRef: testOperationRef("operation:one")
    };
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [conflictingOwner])
    }));
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobCreate,
      runJobList
    }} />);
    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Create job" }));

    await user.click(screen.getByRole("button", { name: "List jobs" }));

    expect((await screen.findAllByText(
      /returned with conflicting identity details/
    )).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Cancel Job" })).toBeNull();
    const details = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    expect(details.value).toContain('"cause": "aggregation-conflict"');
  });

  it("does not invent a current selected snapshot from a replay receipt", async () => {
    const user = userEvent.setup();
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [jobItem("job:first")])
    }));
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "committed",
      httpStatus: 200,
      response: validJobCreateResponse({ replayed: true })
    }));
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobCreate,
      runJobList
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Create job" }));

    expect((await screen.findAllByText(
      "Already submitted (200): job:one"
    )).length).toBeGreaterThan(0);
    expect((screen.getByLabelText(/job:first/) as HTMLInputElement).checked)
      .toBe(true);
    expect(within(screen.getByRole("region", {
      name: "Selected Job details"
    })).getByDisplayValue("Proton reference calculation")).toBeTruthy();
  });

  it("does not submit while authoritative Project scope is refreshing", async () => {
    const user = userEvent.setup();
    const runProjectList = vi
      .fn<() => Promise<ProjectListResult>>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: {
          schemaId: PROJECT_LIST_RESPONSE_SCHEMA_ID,
          projects: [{ projectRef: testProjectRef("project:alpha") }],
          nextCursor: null
        }
      })
      .mockImplementationOnce(() => new Promise(() => undefined));
    const runJobCreate = vi.fn();
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runProjectList, runJobCreate }}
      />
    );
    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Load projects" }));

    const create = screen.getByRole("button", { name: "Create job" }) as HTMLButtonElement;
    expect(create.getAttribute("aria-disabled")).toBe("true");
    const reason = screen.getByText(
      "Wait for Project loading to finish before creating a Job."
    );
    expect(create.getAttribute("aria-describedby")).toBe(reason.id);
    await user.click(create);
    expect(runJobCreate).not.toHaveBeenCalled();
  });

  it("keeps retained Project authority usable while another page loads", async () => {
    const user = userEvent.setup();
    const runProjectList = vi
      .fn<() => Promise<ProjectListResult>>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: {
          schemaId: PROJECT_LIST_RESPONSE_SCHEMA_ID,
          projects: [{ projectRef: testProjectRef("project:alpha") }],
          nextCursor: testProjectListCursor("page_two")
        }
      })
      .mockImplementationOnce(() => new Promise(() => undefined));
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "committed",
      httpStatus: 201,
      response: validJobCreateResponse()
    }));
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runProjectList,
      runJobCreate
    }} />);
    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Load more projects" }));
    await waitFor(() => expect(runProjectList).toHaveBeenCalledTimes(2));
    expect(screen.getByRole("button", { name: "Loading more projects" }))
      .toBeTruthy();

    const create = screen.getByRole("button", { name: "Create job" });
    expect(create.getAttribute("aria-disabled")).toBeNull();
    await user.click(create);
    await waitFor(() => expect(runJobCreate).toHaveBeenCalledOnce());
  });

  it("logs redacted job-create verbose facts without the request body", async () => {
    const user = userEvent.setup();
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "committed",
      httpStatus: 201,
      response: validJobCreateResponse()
    }));
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    await toggleVerboseLogging(user);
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
    let generatedJobRef = "";
    const specificationJson =
      "{\n  \"secret\": \"spec-secret\",\n  \"nested\": [\"leaf-secret\"],\n  \"charge\": 0\n}";
    const serializedSpecification = JSON.stringify({
      secret: "spec-secret",
      nested: ["leaf-secret"],
      charge: 0
    });
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => {
      const serializedBody = JSON.stringify({
        job_ref: generatedJobRef,
        operation_ref: "operation:one",
        project_ref: "project:alpha",
        analysis_kind_ref: "nmr",
        description: "Proton reference calculation",
        specification: { secret: "spec-secret", nested: ["leaf-secret"], charge: 0 }
      });
      return {
        status: "rejected",
        httpStatus: 401,
        problem: {
          status: 401,
          title: [
            "Denied",
            serializedBody,
          specificationJson,
          serializedSpecification,
          "leaf-secret",
          generatedJobRef,
          "operation:one",
          "project:alpha"
          ].join(" | ")
        },
        problemSource: "problem-json"
      };
    });
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateForm(user, specificationJson);
    generatedJobRef = (screen.getByLabelText("job_ref") as HTMLInputElement).value;
    await user.click(screen.getByRole("button", { name: "Create job" }));

    await waitFor(() => {
      expect(
        screen.getByText(
          "Not accepted (401): Denied | [redacted] | [redacted] | [redacted] | [redacted] | [redacted] | [redacted] | [redacted]"
        )
      ).toBeTruthy();
    });
    const details = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    expect(details.value).toContain(
      '"summary": "Denied | [redacted] | [redacted] | [redacted] | [redacted] | [redacted] | [redacted] | [redacted]"'
    );
    for (const leaked of [
      specificationJson,
      serializedSpecification,
      "spec-secret",
      "leaf-secret",
      generatedJobRef,
      "operation:one",
      "project:alpha",
      "nmr"
    ]) {
      expect(details.value).not.toContain(leaked);
    }
  });

  it("does not over-redact useful job-create problem titles for short common values", async () => {
    const user = userEvent.setup();
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "rejected",
      httpStatus: 400,
      problem: {
        status: 400,
        title: "Invalid project id for job specification"
      },
      problemSource: "problem-json"
    }));
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateFormWithValues(user, {
      projectRef: testProjectRef("project:alpha"),
      analysisKindRef: testAnalysisKindRef("nmr"),
      specificationJson: JSON.stringify({ note: "bad" })
    });
    await user.click(screen.getByRole("button", { name: "Create job" }));

    await waitFor(() => {
      expect(
        screen.getByText(
          "Not accepted (400): Invalid project id for job specification"
        )
      ).toBeTruthy();
    });
    expect(
      (screen.getByLabelText("Request and response details") as HTMLTextAreaElement)
        .value
    ).toContain(
      '"summary": "Invalid project id for job specification"'
    );
  });

  it("locks the form while job creation is in flight", async () => {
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
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runJobCreate }}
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
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Stop waiting" })
    );

    const projectRefInput = screen.getByLabelText("Project") as HTMLSelectElement;
    expect(projectRefInput.disabled).toBe(true);
    expect((screen.getByLabelText("job_ref") as HTMLInputElement).disabled).toBe(false);
    expect((screen.getByLabelText("job_ref") as HTMLInputElement).readOnly).toBe(true);
    expect(
      (screen.getByLabelText("Analysis kind") as HTMLSelectElement).disabled
    ).toBe(true);
    expect(
      (screen.getByLabelText("Analysis input (JSON for the current API)") as HTMLTextAreaElement).readOnly
    ).toBe(true);
    await user.selectOptions(projectRefInput, "project:next");
    const specification = screen.getByLabelText(
      "Analysis input (JSON for the current API)"
    ) as HTMLTextAreaElement;
    const frozenSpecification = specification.value;
    specification.focus();
    expect(document.activeElement).toBe(specification);
    fireEvent.change(specification, {
      target: { value: "{\"charge\": 1}" }
    });
    expect(projectRefInput.value).toBe("project:alpha");
    expect(specification.value).toBe(frozenSpecification);
    expect(jobCreateSignal?.aborted).toBe(false);
    specification.blur();
    expect(document.activeElement).toBe(document.body);
    resolveJobCreate?.({
      status: "committed",
      httpStatus: 201,
      response: validJobCreateResponse()
    });

    await waitFor(() => {
      expect(screen.getAllByText("Submitted (201): job:one").length).toBeGreaterThan(0);
    });
    expect(document.activeElement).toBe(document.body);
  });

  it("requires an open credential replacement to be cancelled before job creation", async () => {
    const user = userEvent.setup();
    const importClientSigningJson = vi.fn(importClientSigningJsonImpl);
    const runJobCreate = vi.fn(
      async (): Promise<JobCreateResult> => new Promise(() => undefined)
    );
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ importClientSigningJson, runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    importClientSigningJson.mockClear();
    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Replace" }));
    fireEvent.change(screen.getByLabelText("Credential JSON"), {
      target: { value: CREDENTIAL_JSON }
    });

    const create = screen.getByRole("button", {
      name: "Create job"
    }) as HTMLButtonElement;
    expect(create.getAttribute("aria-disabled")).toBe("true");
    await user.click(create);
    expect(runJobCreate).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByLabelText("Credential JSON")).toBeNull();
    expect(create.disabled).toBe(false);
    await user.click(create);
    await waitFor(() => expect(runJobCreate).toHaveBeenCalledOnce());
    expect(importClientSigningJson).not.toHaveBeenCalled();
  });

  it("does not start job creation while credential import is in flight", async () => {
    const user = userEvent.setup();
    const importClientSigningJson = vi.fn(importClientSigningJsonImpl);
    const runJobCreate = vi.fn();
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ importClientSigningJson, runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Replace" }));
    fireEvent.change(screen.getByLabelText("Credential JSON"), {
      target: { value: CREDENTIAL_JSON }
    });
    importClientSigningJson.mockImplementationOnce(
      () => new Promise(() => undefined)
    );
    await user.click(screen.getByRole("button", { name: "Import typed JSON" }));
    await waitFor(() => expect(importClientSigningJson).toHaveBeenCalledTimes(2));

    const create = screen.getByRole("button", {
      name: "Create job"
    }) as HTMLButtonElement;
    expect(create.getAttribute("aria-disabled")).toBe("true");
    await user.click(create);
    expect(runJobCreate).not.toHaveBeenCalled();
  });

  it("treats local cancellation as ambiguous and preserves exact retry", async () => {
    const user = userEvent.setup();
    vi.mocked(createJobCreateOperationRef)
      .mockReturnValueOnce(testOperationRef("operation:one"))
      .mockReturnValueOnce(testOperationRef("operation:two"));
    let jobCreateSignal: AbortSignal | undefined;
    const runJobCreate = vi.fn(
      async (request: { signal: AbortSignal }): Promise<JobCreateResult> => {
        jobCreateSignal = request.signal;
        return new Promise(() => {});
      }
    );
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Create job" }));
    await waitFor(() => {
      expect(runJobCreate).toHaveBeenCalledOnce();
    });

    await user.click(screen.getByRole("button", { name: "Stop waiting" }));

    expect(jobCreateSignal?.aborted).toBe(true);
    const retryButton = screen.getByRole("button", {
      name: "Retry same submission"
    });
    expect(document.activeElement).toBe(retryButton);
    expect(
      screen.getByText(
        "Stopped waiting. The API did not confirm whether this job was accepted. Retry the same submission."
      )
    ).toBeTruthy();
    expect((screen.getByLabelText("Project") as HTMLSelectElement).disabled)
      .toBe(true);
    expect((screen.getByLabelText("Analysis kind") as HTMLSelectElement).disabled)
      .toBe(true);
    expect((screen.getByLabelText("job_ref") as HTMLInputElement).readOnly)
      .toBe(true);
    const stoppedSpecification = screen.getByLabelText(
      "Analysis input (JSON for the current API)"
    ) as HTMLTextAreaElement;
    expect(stoppedSpecification.disabled).toBe(false);
    expect(stoppedSpecification.readOnly).toBe(true);
    const details = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    expect(details.value).toContain('"owner": "job-create"');
    expect(details.value).toContain('"cause": "stopped-waiting"');
    expect(details.value).toContain(
      '"message": "Stopped waiting. The API did not confirm whether this job was accepted. Retry the same submission."'
    );

    const originalJobRef = (
      screen.getByLabelText("job_ref") as HTMLInputElement
    ).value;
    await user.click(screen.getByRole("button", {
      name: "Stop tracking submission"
    }));
    expect(screen.getByRole("button", {
      name: "Resume same submission"
    })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", {
      name: "Resume same submission"
    }));
    expect((screen.getByLabelText("job_ref") as HTMLInputElement).value)
      .toBe(originalJobRef);
    await user.click(screen.getByRole("button", {
      name: "Resume same submission"
    }));
    expect(screen.getByRole("button", {
      name: "Retry same submission"
    })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", {
      name: "Retry same submission"
    }));
    await user.click(screen.getByRole("button", {
      name: "Stop tracking submission"
    }));
    await user.click(screen.getByRole("button", {
      name: "Start different submission"
    }));

    expect((screen.getByLabelText("job_ref") as HTMLInputElement).value)
      .not.toBe(originalJobRef);
    expect((screen.getByLabelText("operation_ref") as HTMLInputElement).value)
      .toBe("operation:two");
    expect((screen.getByLabelText("Analysis input (JSON for the current API)") as HTMLTextAreaElement).value)
      .toBe(JSON.stringify({ charge: 0, basis: "sto-3g" }));
    expect(screen.getByRole("button", { name: "Create job" })).toBeTruthy();
    expect(document.activeElement).toBe(
      screen.getByLabelText("Analysis input (JSON for the current API)")
    );
    expect(screen.queryByLabelText(
      "Unresolved Job submission evidence"
    )).toBeNull();
    expect((screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement).value).toBe(
      "The current action has not produced signed request details."
    );
  });

  it("keeps the original evidence when stopping an exact submission retry", async () => {
    const user = userEvent.setup();
    const runJobCreate = vi
      .fn<() => Promise<JobCreateResult>>()
      .mockResolvedValueOnce({
        status: "unconfirmed",
        cause: "unconfirmed-response",
        httpStatus: 503,
        problem: {
          status: 503,
          title: "Original response",
          requestId: "request:original-attempt"
        },
        problemSource: "problem-json",
        message: "The original response was ambiguous."
      })
      .mockImplementationOnce(() => new Promise(() => {}));
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Create job" }));
    await user.click(await screen.findByRole("button", {
      name: "Retry same submission"
    }));
    await waitFor(() => expect(runJobCreate).toHaveBeenCalledTimes(2));
    await user.click(screen.getByRole("button", { name: "Stop waiting" }));

    const retained = screen.getByLabelText(
      "Unresolved Job submission evidence"
    ) as HTMLTextAreaElement;
    expect(retained.value).toContain('"requestId": "request:original-attempt"');
    expect(retained.value).toContain('"summary": "Original response"');
    expect(retained.value).not.toContain('"cause": "stopped-waiting"');
    const latest = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    expect(latest.value).toContain('"cause": "stopped-waiting"');
    expect(latest.value).not.toContain("request:original-attempt");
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
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    await toggleVerboseLogging(user);
    await user.click(screen.getByRole("button", { name: "Create job" }));
    await waitFor(() => {
      expect(runJobCreate).toHaveBeenCalledTimes(1);
    });

    unmount();
    expect(jobCreateSignal?.aborted).toBe(true);
    resolveJobCreate?.({
      status: "committed",
      httpStatus: 201,
      response: validJobCreateResponse()
    });
    await Promise.resolve();
    expect(log).not.toHaveBeenCalled();
  });

  it("uses one selected project for create and list", async () => {
    const user = userEvent.setup();
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} />);

    await enterReadyCredential(user);
    await selectProjectScope(user);
    expect(projectScopeSelect().value).toBe("project:alpha");
    expect(getCreateJobSection().getByText("project:alpha")).toBeTruthy();
    expect(
      within(screen.getByRole("region", { name: "Job list" })).getByText(
        "project:alpha"
      )
    ).toBeTruthy();
  });

  it("admits AnalysisKind scope only from discovered options", async () => {
    const user = userEvent.setup();
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} />);

    await enterReadyCredential(user);
    await selectProjectScope(user);
    const analysisKindSelect = screen.getByLabelText(
      "Analysis kind"
    ) as HTMLSelectElement;
    const undiscoveredRef = testAnalysisKindRef("forged");
    const undiscoveredOption = document.createElement("option");
    undiscoveredOption.value = undiscoveredRef;
    undiscoveredOption.textContent = "Forged";
    analysisKindSelect.append(undiscoveredOption);

    fireEvent.change(analysisKindSelect, {
      target: { value: undiscoveredRef }
    });

    expect(getCreateJobSection().getByText("Not selected")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Create job" })
      .getAttribute("aria-disabled")).toBe("true");

    await user.selectOptions(analysisKindSelect, "nmr");

    expect(getCreateJobSection().getByText("nmr")).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "Create job" }) as HTMLButtonElement)
        .disabled
    ).toBe(false);
  });

  it("rejects a detached AnalysisKind selection after Project scope changes", async () => {
    const user = userEvent.setup();
    const runAnalysisKindList = vi
      .fn<() => Promise<AnalysisKindListResult>>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: {
          schemaId: ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID,
          projectRef: testProjectRef("project:alpha"),
          analysisKinds: [{ analysisKindRef: testAnalysisKindRef("old"), name: "Old" }],
          nextCursor: null
        }
      })
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: {
          schemaId: ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID,
          projectRef: testProjectRef("project:next"),
          analysisKinds: [{ analysisKindRef: testAnalysisKindRef("current"), name: "Current" }],
          nextCursor: null
        }
      });
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ runAnalysisKindList }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    const stale = screen.getByLabelText("Analysis kind") as HTMLSelectElement;
    await user.selectOptions(stale, "old");
    await user.selectOptions(projectScopeSelect(), "project:next");
    const current = await screen.findByLabelText("Analysis kind") as HTMLSelectElement;
    await user.selectOptions(current, "current");

    fireEvent.change(stale, { target: { value: "old" } });

    expect(current.value).toBe("current");
    expect(getCreateJobSection().getByText("current")).toBeTruthy();
  });

  it("advances through complete singleton discoveries without extra choices", async () => {
    const user = userEvent.setup();
    const runProjectList = vi.fn(async (): Promise<ProjectListResult> => ({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: PROJECT_LIST_RESPONSE_SCHEMA_ID,
        projects: [{ projectRef: testProjectRef("project:alpha") }],
        nextCursor: null
      }
    }));
    const runAnalysisKindList = vi.fn(
      async (): Promise<AnalysisKindListResult> => ({
        status: "success",
        httpStatus: 200,
        response: {
          schemaId: ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID,
          projectRef: testProjectRef("project:alpha"),
          analysisKinds: [
            { analysisKindRef: testAnalysisKindRef("nmr"), name: "NMR" }
          ],
          nextCursor: null
        }
      })
    );
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [jobItem("job:first")])
    }));
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runProjectList, runAnalysisKindList, runJobList }}
      />
    );
    await enterReadyCredential(user);

    await user.click(screen.getByRole("button", { name: "Load projects" }));

    await waitFor(() => {
      expect(projectScopeSelect().value).toBe("project:alpha");
      expect(
        (screen.getByLabelText("Analysis kind") as HTMLSelectElement).value
      ).toBe("nmr");
      expect((screen.getByLabelText(/job:first/) as HTMLInputElement).checked)
        .toBe(true);
    });
    expect(runAnalysisKindList).toHaveBeenCalledOnce();
    expect(runJobList).toHaveBeenCalledOnce();
    await waitFor(() => {
      const snapshots = [
        screen.getByLabelText("Request and response details"),
        ...screen.getAllByLabelText(/Earlier request and response details/)
      ].map((field) => JSON.parse((field as HTMLTextAreaElement).value));
      for (const owner of ["project-list", "analysis-kind-list", "job-list"]) {
        expect(snapshots.find((snapshot) => snapshot.owner === owner)?.outcome)
          .toMatchObject({ kind: "response", status: 200 });
      }
    });
  });

  it("loads and appends project pages without replacing earlier choices", async () => {
    const user = userEvent.setup();
    let resolveSecondPage!: (result: ProjectListResult) => void;
    const runProjectList = vi
      .fn<() => Promise<ProjectListResult>>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: {
          schemaId: PROJECT_LIST_RESPONSE_SCHEMA_ID,
          projects: [{ projectRef: testProjectRef("project:first") }],
          nextCursor: testProjectListCursor("page_two")
        }
      })
      .mockImplementationOnce(
        () => new Promise((resolve) => { resolveSecondPage = resolve; })
      );
    const buildProjectListUrl = vi.fn((_client, query) => {
      const search = new URLSearchParams();
      search.set("limit", String(query.limit));
      if (query.cursor !== undefined) search.set("cursor", query.cursor);
      return `https://api.example.test/v1/projects?${search}`;
    });
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runProjectList, buildProjectListUrl }}
      />
    );
    await enterReadyCredential(user);

    await user.click(screen.getByRole("button", { name: "Load projects" }));
    await waitFor(() => expect(screen.getByLabelText("Project")).toBeTruthy());
    expect(screen.getByText("1 project visible.").getAttribute("role")).toBe("status");
    expect(buildProjectListUrl).toHaveBeenNthCalledWith(1, expect.anything(), {
      limit: 100
    });
    const loadMore = screen.getByRole("button", { name: "Load more projects" });
    await user.click(loadMore);
    const loading = screen.getByRole("button", { name: "Loading more projects" });
    expect(loading).toBe(loadMore);
    expect((loading as HTMLButtonElement).disabled).toBe(true);
    expect(document.activeElement).toBe(loading);
    resolveSecondPage({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: PROJECT_LIST_RESPONSE_SCHEMA_ID,
        projects: [{ projectRef: testProjectRef("project:second") }],
        nextCursor: null
      }
    });

    await waitFor(() => {
      const values = Array.from(projectScopeSelect().options).map((option) => option.value);
      expect(values).toEqual(["", "project:first", "project:second"]);
    });
    expect(screen.getByText("2 projects visible.")).toBeTruthy();
    expect(buildProjectListUrl).toHaveBeenNthCalledWith(2, expect.anything(), {
      limit: 100,
      cursor: "page_two"
    });
  });

  it("admits only one live Project refresh and rejects an obsolete page", async () => {
    const user = userEvent.setup();
    const runProjectList = vi
      .fn<() => Promise<ProjectListResult>>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: {
          schemaId: PROJECT_LIST_RESPONSE_SCHEMA_ID,
          projects: [{ projectRef: testProjectRef("project:first") }],
          nextCursor: testProjectListCursor("page_two")
        }
      })
      .mockImplementationOnce(() => new Promise(() => {}));
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runProjectList
    }} />);
    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Load projects" }));
    const obsoletePage = await screen.findByRole("button", {
      name: "Load more projects"
    });
    const refresh = screen.getByRole("button", { name: "Load projects" });

    fireEvent.click(refresh);
    fireEvent.click(refresh);
    fireEvent.click(obsoletePage);

    await waitFor(() => expect(runProjectList).toHaveBeenCalledTimes(2));
  });

  it("rejects detached Project selection from an older credential epoch", async () => {
    const user = userEvent.setup();
    const runProjectList = vi
      .fn<() => Promise<ProjectListResult>>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: {
          schemaId: PROJECT_LIST_RESPONSE_SCHEMA_ID,
          projects: [{ projectRef: testProjectRef("project:old") }],
          nextCursor: null
        }
      })
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: {
          schemaId: PROJECT_LIST_RESPONSE_SCHEMA_ID,
          projects: [{ projectRef: testProjectRef("project:current") }],
          nextCursor: null
        }
      });
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runProjectList
    }} />);
    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Load projects" }));
    const stale = await screen.findByLabelText("Project") as HTMLSelectElement;
    await user.selectOptions(stale, "project:old");

    await replaceCredential(user);
    await user.click(screen.getByRole("button", { name: "Load projects" }));
    const current = await screen.findByLabelText("Project") as HTMLSelectElement;
    await user.selectOptions(current, "project:current");
    fireEvent.change(stale, { target: { value: "project:old" } });

    expect(current.value).toBe("project:current");
  });

  it("suppresses stale analysis kinds after a project switch", async () => {
    const user = userEvent.setup();
    let resolveFirst!: (result: AnalysisKindListResult) => void;
    const runAnalysisKindList = vi
      .fn<() => Promise<AnalysisKindListResult>>()
      .mockImplementationOnce(
        () => new Promise((resolve) => { resolveFirst = resolve; })
      )
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: {
          schemaId: ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID,
          projectRef: testProjectRef("project:next"),
          analysisKinds: [{ analysisKindRef: testAnalysisKindRef("new"), name: "New" }],
          nextCursor: null
        }
      });
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runAnalysisKindList }}
      />
    );
    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Load projects" }));
    await waitFor(() => expect(screen.getByLabelText("Project")).toBeTruthy());
    await user.selectOptions(projectScopeSelect(), "project:alpha");
    await user.selectOptions(projectScopeSelect(), "project:next");
    await waitFor(() => expect(screen.getByLabelText("Analysis kind")).toBeTruthy());

    resolveFirst({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID,
        projectRef: testProjectRef("project:alpha"),
        analysisKinds: [{ analysisKindRef: testAnalysisKindRef("stale"), name: "Stale" }],
        nextCursor: null
      }
    });
    await Promise.resolve();
    expect(screen.getByRole("option", { name: "New (new)" })).toBeTruthy();
    expect(screen.queryByRole("option", { name: "Stale (stale)" })).toBeNull();
  });

  it("states empty and failed project discovery clearly", async () => {
    const user = userEvent.setup();
    const runProjectList = vi
      .fn<() => Promise<ProjectListResult>>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: {
          schemaId: PROJECT_LIST_RESPONSE_SCHEMA_ID,
          projects: [],
          nextCursor: null
        }
      })
      .mockResolvedValueOnce({
        status: "network-error",
        message: "Project-list request failed."
      });
    render(
      <NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ runProjectList }} />
    );
    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Load projects" }));
    await waitFor(() => {
      expect(screen.getByText("No projects are available for this credential.")).toBeTruthy();
    });
    await user.click(screen.getByRole("button", { name: "Load projects" }));
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toBe("Project-list request failed.");
    });
  });

  it("shows every admitted Job detail when a Job is selected", async () => {
    const user = userEvent.setup();
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [jobItem("job:first")])
    }));
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runJobList }}
      />
    );
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));

    const selected = await screen.findByLabelText(/job:first/);
    await user.click(selected);

    const details = screen.getByRole("region", { name: "Selected Job details" });
    expect(selected.getAttribute("aria-controls")).toBe(details.id);
    expect(within(details).getByText("job:first")).toBeTruthy();
    expect((within(details).getByLabelText(
      "Human description"
    ) as HTMLTextAreaElement).value).toBe("Proton reference calculation");
    expect(within(details).getByText("Submitted")).toBeTruthy();
    expect(within(details).getByText(/2026-07-13T09:00:00Z/)).toBeTruthy();
    expect(within(details).getByText("project:alpha")).toBeTruthy();
    expect(within(details).getByText("nmr")).toBeTruthy();
    expect(within(details).getByText("principal:one")).toBeTruthy();
    expect(within(details).getByText("operation:job:first")).toBeTruthy();
    expect(within(details).getAllByText(FINGERPRINT)).toHaveLength(2);
  });

  it("signs an exact description PATCH and publishes the returned current Job", async () => {
    const user = userEvent.setup();
    const initial = jobItem("job:first");
    const description = requireJobDescription(
      "updated Job description",
      "Reassigned proton reference"
    );
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [initial])
    }));
    const runJobDescriptionUpdate = vi.fn<
      (_request: SignedJobDescriptionUpdateRequest) =>
        Promise<JobDescriptionUpdateResult>
    >(async () => ({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: JOB_DESCRIPTION_UPDATE_RESPONSE_SCHEMA_ID,
        job: { ...initial, description }
      }
    }));
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobDescriptionUpdate
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    expect(screen.getByRole("button", { name: "Cancel Job" })).toBeTruthy();
    const editor = screen.getByLabelText("Human description");
    await user.clear(editor);
    await user.type(editor, description);
    await user.click(screen.getByRole("button", { name: "Save description" }));

    await screen.findByText("Description saved.");
    expect(runJobDescriptionUpdate).toHaveBeenCalledWith(expect.objectContaining({
      signedRequest: expect.objectContaining({
        method: "PATCH",
        url: "https://api.example.test/v1/jobs/job:first",
        body: JSON.stringify({ description })
      })
    }));
    expect((editor as HTMLTextAreaElement).value).toBe(description);
    expect(screen.getByLabelText(/job:first/).closest("label")?.textContent)
      .toContain(description);
    const developerDetails = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    expect(developerDetails.value).toContain('"owner": "job-description-update"');
    expect(developerDetails.value).not.toContain(description);
  });

  it("keeps an invalid description edit visible without signing it", async () => {
    const user = userEvent.setup();
    const signSigningMaterial = vi.fn<typeof signRfc9421SigningMaterial>(signRfc9421SigningMaterial);
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [jobItem("job:first")])
    }));
    const runJobDescriptionUpdate = vi.fn();
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      signSigningMaterial,
      runJobList,
      runJobDescriptionUpdate
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    signSigningMaterial.mockClear();
    const editor = screen.getByLabelText("Human description");
    const invalid = "invalid\u0000description";
    fireEvent.change(editor, { target: { value: invalid } });
    await user.click(screen.getByRole("button", { name: "Save description" }));

    expect((editor as HTMLTextAreaElement).value).toBe(invalid);
    expect(screen.getByText(
      "Job description is invalid. Enter at least one Unicode character; null and invalid Unicode characters are not allowed."
    )).toBeTruthy();
    expect(signSigningMaterial).not.toHaveBeenCalled();
    expect(runJobDescriptionUpdate).not.toHaveBeenCalled();
  });

  it("keeps editing available after a definitive description rejection", async () => {
    const user = userEvent.setup();
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [jobItem("job:first")])
    }));
    const runJobDescriptionUpdate = vi.fn(
      async (): Promise<JobDescriptionUpdateResult> => ({
        status: "rejected",
        httpStatus: 403,
        problem: { status: 403, title: "Authorization denied" },
        problemSource: "problem-json"
      })
    );
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobDescriptionUpdate
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    const editor = screen.getByLabelText("Human description");
    await user.clear(editor);
    await user.type(editor, "Rejected edit");
    await user.click(screen.getByRole("button", { name: "Save description" }));

    expect(await screen.findByText(
      "Description was not changed (403): Authorization denied"
    )).toBeTruthy();
    expect(screen.queryByRole("button", {
      name: "Retry same description"
    })).toBeNull();
    await user.clear(editor);
    await user.type(editor, "Corrected edit");
    await user.click(screen.getByRole("button", { name: "Save description" }));
    await waitFor(() => expect(runJobDescriptionUpdate).toHaveBeenCalledTimes(2));
  });

  it("keeps handed-off description mutation context until it settles", async () => {
    const user = userEvent.setup();
    const first = jobItem("job:first");
    let handoffWasGuarded = false;
    let resolveUpdate!: (result: JobDescriptionUpdateResult) => void;
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [
        first,
        jobItem("job:second")
      ])
    }));
    const runJobDescriptionUpdate = vi.fn(
      (): Promise<JobDescriptionUpdateResult> => {
        const unload = new Event("beforeunload", { cancelable: true });
        handoffWasGuarded =
          !window.dispatchEvent(unload) && unload.defaultPrevented;
        return new Promise((resolve) => { resolveUpdate = resolve; });
      }
    );
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobDescriptionUpdate
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    const editor = screen.getByLabelText("Human description");
    await user.clear(editor);
    await user.type(editor, "Pending edit");
    await user.click(screen.getByRole("button", { name: "Save description" }));
    await screen.findByText("Saving description.");

    expect(handoffWasGuarded).toBe(true);
    expect((screen.getByLabelText(/job:second/) as HTMLInputElement).disabled)
      .toBe(true);
    expect((screen.getByRole("button", { name: "Replace" }) as HTMLButtonElement)
      .disabled).toBe(true);
    expect((screen.getByLabelText("Analysis kind") as HTMLSelectElement).disabled)
      .toBe(false);
    const guardedUnload = new Event("beforeunload", { cancelable: true });
    expect(window.dispatchEvent(guardedUnload)).toBe(false);
    expect(guardedUnload.defaultPrevented).toBe(true);

    resolveUpdate({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: JOB_DESCRIPTION_UPDATE_RESPONSE_SCHEMA_ID,
        job: { ...first, description: requireJobDescription(
          "settled description",
          "Pending edit"
        ) }
      }
    });
    await screen.findByText("Description saved.");
    expect((screen.getByLabelText(/job:second/) as HTMLInputElement).disabled)
      .toBe(false);
  });

  it("permits only the same description retry after an unconfirmed PATCH", async () => {
    const user = userEvent.setup();
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [
        jobItem("job:first"),
        jobItem("job:second")
      ])
    }));
    const runJobDescriptionUpdate = vi
      .fn<() => Promise<JobDescriptionUpdateResult>>()
      .mockResolvedValueOnce({
        status: "unconfirmed",
        cause: "network-error",
        message:
          "The description update failed at the network boundary and is unconfirmed."
      })
      .mockResolvedValueOnce({
        status: "rejected",
        httpStatus: 403,
        problem: { status: 403, title: "Authorization denied" },
        problemSource: "problem-json"
      });
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobDescriptionUpdate
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    const editor = screen.getByLabelText("Human description");
    await user.clear(editor);
    await user.type(editor, "Unconfirmed edit");
    await user.click(screen.getByRole("button", { name: "Save description" }));

    const retry = await screen.findByRole("button", {
      name: "Retry same description"
    });
    expect((retry as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByLabelText(/job:second/) as HTMLInputElement).disabled)
      .toBe(true);
    expect((screen.getByRole("button", { name: "Replace" }) as HTMLButtonElement)
      .disabled).toBe(true);
    fireEvent.change(editor, { target: { value: "Different edit" } });
    expect((screen.getByRole("button", {
      name: "Save description"
    }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(editor, { target: { value: "Unconfirmed edit" } });
    await user.click(screen.getByRole("button", {
      name: "Retry same description"
    }));
    await waitFor(() => expect(runJobDescriptionUpdate).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(
      "The retry was rejected (403): Authorization denied. The earlier description outcome remains unconfirmed."
    )).toBeTruthy();
    expect(screen.getByRole("button", {
      name: "Retry same description"
    })).toBeTruthy();
    expect((screen.getByLabelText(
      "Unresolved Job description evidence"
    ) as HTMLTextAreaElement).value).toContain('"cause": "network-error"');
    await user.click(screen.getByRole("button", {
      name: "Stop tracking description update"
    }));
    expect((screen.getByRole("button", {
      name: "Save description"
    }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole("button", {
      name: "Discard description recovery"
    }));
    expect(screen.queryByLabelText(
      "Unresolved Job description evidence"
    )).toBeNull();
    expect((screen.getByRole("button", {
      name: "Save description"
    }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("preserves description uncertainty across an API-origin change", async () => {
    const user = userEvent.setup();
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [jobItem("job:first")])
    }));
    const runJobDescriptionUpdate = vi.fn(
      async (): Promise<JobDescriptionUpdateResult> => ({
        status: "unconfirmed",
        cause: "network-error",
        message: "The description outcome is unknown."
      })
    );
    const ports = { runJobList, runJobDescriptionUpdate };
    const { rerender } = render(
      <NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={ports} />
    );
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    const editor = screen.getByLabelText("Human description");
    await user.clear(editor);
    await user.type(editor, "Uncertain description");
    await user.click(screen.getByRole("button", { name: "Save description" }));
    await screen.findByText("The description outcome is unknown.");

    rerender(
      <NmrWorkspace
        runtimeConfig={{ nmrApiOrigin: "https://next-api.example.test" }}
        workspacePorts={ports}
      />
    );

    const recovery = await screen.findByRole("region", {
      name: "Description update recovery"
    });
    expect(within(recovery).getByText("job:first")).toBeTruthy();
    expect(within(recovery).getByText("project:alpha")).toBeTruthy();
    expect(within(recovery).getByText("https://api.example.test")).toBeTruthy();
    expect(within(recovery).getByText(
      "The description outcome is unknown."
    )).toBeTruthy();

    await user.click(within(recovery).getByRole("button", {
      name: "Stop tracking description update"
    }));
    const loadProjects = await screen.findByRole("button", {
      name: "Load projects"
    });
    expect((loadProjects as HTMLButtonElement).disabled).toBe(false);
    expect(within(recovery).getByText(
      "This description update is no longer tracked. Its original outcome remains unknown."
    )).toBeTruthy();
  });

  it("settles pinned description evidence when an origin change aborts handoff", async () => {
    const user = userEvent.setup();
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [jobItem("job:first")])
    }));
    const runJobDescriptionUpdate = vi.fn(
      () => new Promise<JobDescriptionUpdateResult>(() => {})
    );
    const runAuthenticationVerification = vi.fn(
      async (): Promise<AuthenticationVerificationResult> => ({
        status: "success",
        httpStatus: 204
      })
    );
    const ports = {
      runAuthenticationVerification,
      runJobList,
      runJobDescriptionUpdate
    };
    const { rerender } = render(
      <NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={ports} />
    );
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    const editor = screen.getByLabelText("Human description");
    await user.clear(editor);
    await user.type(editor, "Pending description");
    await user.click(screen.getByRole("button", { name: "Save description" }));
    await waitFor(() => expect(runJobDescriptionUpdate).toHaveBeenCalledOnce());

    rerender(
      <NmrWorkspace
        runtimeConfig={{ nmrApiOrigin: "https://next-api.example.test" }}
        workspacePorts={ports}
      />
    );
    await user.click(screen.getByRole("button", {
      name: "Verify API authentication"
    }));
    await waitFor(() => expect(runAuthenticationVerification).toHaveBeenCalledOnce());

    expect((await screen.findByLabelText(
      "Unresolved Job description evidence"
    ) as HTMLTextAreaElement).value).toContain('"cause": "stopped-waiting"');
  });

  it("does not invent description uncertainty when origin changes during signing", async () => {
    const user = userEvent.setup();
    const signSigningMaterial = vi.fn<typeof signRfc9421SigningMaterial>(signRfc9421SigningMaterial);
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [jobItem("job:first")])
    }));
    const runJobDescriptionUpdate = vi.fn();
    const ports = {
      signSigningMaterial,
      runJobList,
      runJobDescriptionUpdate
    };
    const { rerender } = render(
      <NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={ports} />
    );
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    const editor = screen.getByLabelText("Human description");
    await user.clear(editor);
    await user.type(editor, "Pending signature");
    signSigningMaterial.mockImplementationOnce(() => new Promise<never>(() => {}));
    await user.click(screen.getByRole("button", { name: "Save description" }));
    await screen.findByText("Preparing description update.");
    expect(screen.getByRole("button", { name: "List jobs" })
      .getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByText(
      "Finish preparing the description update before refreshing Jobs."
    )).toBeTruthy();
    await user.click(screen.getByRole("button", {
      name: "Cancel description preparation"
    }));
    expect(runJobDescriptionUpdate).not.toHaveBeenCalled();
    expect((screen.getByRole("button", {
      name: "Save description"
    }) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByRole("button", {
      name: "List jobs"
    }) as HTMLButtonElement).disabled).toBe(false);

    signSigningMaterial.mockImplementationOnce(() => new Promise<never>(() => {}));
    await user.click(screen.getByRole("button", { name: "Save description" }));
    await screen.findByText("Preparing description update.");

    rerender(
      <NmrWorkspace
        runtimeConfig={{ nmrApiOrigin: "https://next-api.example.test" }}
        workspacePorts={ports}
      />
    );

    await screen.findByText("Ready");
    expect(screen.queryByRole("region", {
      name: "Description update recovery"
    })).toBeNull();
    expect(runJobDescriptionUpdate).not.toHaveBeenCalled();
  });

  it("reports refresh convergence as observation rather than commit proof", async () => {
    const user = userEvent.setup();
    const initial = jobItem("job:first");
    const desired = requireJobDescription(
      "observed Job description",
      "Observed description"
    );
    const runJobList = vi
      .fn<() => Promise<JobListResult>>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse("project:alpha", [initial])
      })
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse("project:alpha", [
          { ...initial, description: desired }
        ])
      });
    const runJobDescriptionUpdate = vi.fn(
      async (): Promise<JobDescriptionUpdateResult> => ({
        status: "unconfirmed",
        cause: "timeout",
        message: "The description outcome is unknown."
      })
    );
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobDescriptionUpdate
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    const editor = screen.getByLabelText("Human description");
    await user.clear(editor);
    await user.type(editor, desired);
    await user.click(screen.getByRole("button", { name: "Save description" }));
    await screen.findByText("The description outcome is unknown.");

    await user.click(screen.getByRole("button", { name: "List jobs" }));

    expect(await screen.findByText(
      "Refresh observed the requested description as the current value."
    )).toBeTruthy();
    expect(screen.queryByText("Description saved.")).toBeNull();
  });

  it("appends and deduplicates Job pages while preserving selection", async () => {
    const user = userEvent.setup();
    const firstJob = jobItem("job:first");
    const secondJob = jobItem("job:second");
    let resolveSecondPage!: (result: JobListResult) => void;
    const runJobList = vi
      .fn<() => Promise<JobListResult>>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse(
          "project:alpha",
          [firstJob],
          testJobListCursor("page_two")
        )
      })
      .mockImplementationOnce(
        () => new Promise((resolve) => { resolveSecondPage = resolve; })
      );
    const buildJobListUrl = vi.fn((_client, query) => {
      const search = new URLSearchParams({ project_ref: query.projectRef, limit: String(query.limit) });
      if (query.cursor !== undefined) search.set("cursor", query.cursor);
      return `https://api.example.test/v1/jobs?${search}`;
    });
    const runJobDescriptionUpdate = vi.fn();
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      buildJobListUrl,
      runJobDescriptionUpdate
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    const description = screen.getByLabelText("Human description");
    await user.clear(description);
    await user.type(description, "Updated while paging");
    const saveDescription = screen.getByRole("button", {
      name: "Save description"
    });
    expect((saveDescription as HTMLButtonElement).disabled).toBe(false);
    const loadMore = screen.getByRole("button", { name: "Load more jobs" });
    loadMore.focus();
    fireEvent.click(loadMore);
    fireEvent.click(loadMore);
    await waitFor(() => expect(runJobList).toHaveBeenCalledTimes(2));
    const loading = screen.getByRole("button", { name: "Loading more jobs" });
    expect(loading).toBe(loadMore);
    expect((loading as HTMLButtonElement).disabled).toBe(true);
    expect(document.activeElement).toBe(loading);
    const refreshJobs = screen.getByRole("button", { name: "List jobs" });
    const refreshReason = screen.getByText(
      "Wait for the current Jobs request to finish."
    );
    expect(refreshJobs.getAttribute("aria-disabled")).toBe("true");
    expect(refreshJobs.getAttribute("aria-describedby")).toBe(refreshReason.id);
    expect((saveDescription as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(saveDescription);
    expect(runJobDescriptionUpdate).not.toHaveBeenCalled();
    resolveSecondPage({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [secondJob], null)
    });
    await waitFor(() => expect(screen.getByText("2 Jobs shown.")).toBeTruthy());
    expect((screen.getByLabelText(/job:first/) as HTMLInputElement).checked).toBe(true);
    expect((saveDescription as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByRole("button", { name: "Cancel Job" })).toBeTruthy();
    expect(within(screen.getByRole("region", {
      name: "Selected Job details"
    })).getByDisplayValue("Updated while paging")).toBeTruthy();
    const developerDetails = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    expect(developerDetails.value).toContain("cursor=%5Bredacted%5D");
    expect(developerDetails.value).not.toContain("page_two");
    expect(buildJobListUrl).toHaveBeenNthCalledWith(2, expect.anything(), {
      projectRef: testProjectRef("project:alpha"),
      limit: 100,
      cursor: "page_two"
    });
  });

  it("admits only one same-tick Job refresh", async () => {
    const user = userEvent.setup();
    let resolveList!: (result: JobListResult) => void;
    const runJobList = vi.fn(
      () => new Promise<JobListResult>((resolve) => { resolveList = resolve; })
    );
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ runJobList }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    const refresh = screen.getByRole("button", { name: "List jobs" });

    fireEvent.click(refresh);
    fireEvent.click(refresh);

    await waitFor(() => expect(runJobList).toHaveBeenCalledOnce());
    resolveList({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [])
    });
    await screen.findByText("0 Jobs shown.");
  });

  it("rejects a detached Job selection after Project scope changes", async () => {
    const user = userEvent.setup();
    const runJobList = vi
      .fn<() => Promise<JobListResult>>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse("project:alpha", [jobItem("job:old")])
      })
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse("project:next", [
          { ...jobItem("job:current"), projectRef: testProjectRef("project:next") }
        ])
      });
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ runJobList }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    const stale = await screen.findByLabelText(/job:old/);
    await user.selectOptions(projectScopeSelect(), "project:next");
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    const current = await screen.findByLabelText(/job:current/);
    await user.click(current);

    fireEvent.click(stale);

    expect((current as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText("Selected Job:").parentElement?.textContent)
      .toContain("job:current");
  });

  it("rejects a Job-list response for a different Project at ingestion", async () => {
    const user = userEvent.setup();
    const runJobList = vi
      .fn<() => Promise<JobListResult>>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse(
          "project:alpha",
          [jobItem("job:first")]
        )
      })
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse(
          "project:other",
          [jobItem("job:intruder")]
        )
      });
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runJobList }}
      />
    );
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    const retained = await screen.findByLabelText(/job:first/);
    await user.click(retained);

    await user.click(screen.getByRole("button", { name: "List jobs" }));

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Malformed job-list response (200): Job-list response Project did not match the request."
    );
    expect(screen.queryByLabelText(/job:intruder/)).toBeNull();
    expect((retained as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByRole("button", { name: "Cancel Job" })).toBeNull();
    expect(
      screen.getByText(
        "Refresh Jobs successfully before starting a cancellation from retained data."
      )
    ).toBeTruthy();
    expect(
      (screen.getByLabelText("Request and response details") as HTMLTextAreaElement)
        .value
    ).toContain('"cause": "malformed-response"');
  });

  it("rejects a foreign-Project Job inside a matching list response", async () => {
    const user = userEvent.setup();
    const runJobList = vi.fn<() => Promise<JobListResult>>().mockResolvedValue({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [
        { ...jobItem("job:intruder"), projectRef: testProjectRef("project:other") }
      ])
    });
    render(
      <NmrWorkspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runJobList }}
      />
    );
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Malformed job-list response (200): Job-list response Project did not match the request."
    );
    expect(screen.queryByLabelText(/job:intruder/)).toBeNull();
  });

  it("retains Jobs and retries the exact failed pagination cursor", async () => {
    const user = userEvent.setup();
    const runJobList = vi
      .fn<() => Promise<JobListResult>>()
      .mockResolvedValueOnce({ status: "success", httpStatus: 200, response: validJobListResponse("project:alpha", [jobItem("job:first")], testJobListCursor("page_two")) })
      .mockResolvedValueOnce({
        status: "problem",
        httpStatus: 503,
        problem: {
          status: 503,
          title: "Job page page_two failed.",
          requestId: "request:page_two"
        },
        problemSource: "problem-json"
      })
      .mockResolvedValueOnce({ status: "success", httpStatus: 200, response: validJobListResponse("project:alpha", [jobItem("job:second")], null) });
    const buildJobListUrl = vi.fn((_client, query) => {
      const search = new URLSearchParams({ project_ref: query.projectRef, limit: String(query.limit) });
      if (query.cursor !== undefined) search.set("cursor", query.cursor);
      return `https://api.example.test/v1/jobs?${search}`;
    });
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ runJobList, buildJobListUrl }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByRole("button", { name: "Load more jobs" }));
    await waitFor(() =>
      expect(screen.getByText("Problem (503): Job page [redacted] failed.")).toBeTruthy()
    );
    const developerDetails = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    expect(developerDetails.value).not.toContain("page_two");
    expect(developerDetails.value).toContain('"requestId": "request:[redacted]"');
    expect(
      within(screen.getByRole("region", { name: "Job list" })).getAllByText("job:first")
    ).toBeTruthy();
    await user.click(screen.getByLabelText(/job:first/));
    expect(screen.getByRole("button", { name: "Cancel Job" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Retry jobs" }));
    await waitFor(() => expect(screen.getByText("2 Jobs shown.")).toBeTruthy());
    expect(buildJobListUrl).toHaveBeenNthCalledWith(3, expect.anything(), {
      projectRef: testProjectRef("project:alpha"),
      limit: 100,
      cursor: "page_two"
    });
  });

  it("retains verified Jobs and selection when a full refresh fails", async () => {
    const user = userEvent.setup();
    const runJobList = vi
      .fn<() => Promise<JobListResult>>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse("project:alpha", [jobItem("job:first")])
      })
      .mockResolvedValueOnce({ status: "network-error", message: "Job refresh failed." });
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ runJobList }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    const selectedJob = await screen.findByLabelText(/job:first/);
    await user.click(selectedJob);

    await user.click(screen.getByRole("button", { name: "List jobs" }));

    await waitFor(() => expect(screen.getByText("Network error: Job refresh failed.")).toBeTruthy());
    expect(
      within(screen.getByRole("region", { name: "Job list" })).getAllByText("job:first")
    ).toBeTruthy();
    expect((screen.getByLabelText(/job:first/) as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByRole("button", { name: "Cancel Job" })).toBeNull();
    expect(
      screen.getByText(/Refresh Jobs successfully before starting a cancellation/)
    ).toBeTruthy();
  });

  it("rejects a detached description command after Job evidence becomes retained", async () => {
    const user = userEvent.setup();
    let resolveRefresh!: (result: JobListResult) => void;
    const runJobList = vi
      .fn<() => Promise<JobListResult>>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse("project:alpha", [jobItem("job:first")])
      })
      .mockImplementationOnce(() => new Promise((resolve) => {
        resolveRefresh = resolve;
      }));
    const runJobDescriptionUpdate = vi.fn();
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobDescriptionUpdate
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    await user.clear(screen.getByLabelText("Human description"));
    await user.type(screen.getByLabelText("Human description"), "New label");
    const detachedSave = screen.getByRole("button", {
      name: "Save description"
    });
    expect((detachedSave as HTMLButtonElement).disabled).toBe(false);

    await user.click(screen.getByRole("button", { name: "List jobs" }));
    (detachedSave as HTMLButtonElement).disabled = false;
    fireEvent.click(detachedSave);

    expect(runJobDescriptionUpdate).not.toHaveBeenCalled();
    resolveRefresh({ status: "network-error", message: "Refresh failed." });
    await screen.findByText("Network error: Refresh failed.");
  });

  it("rejects a detached description command while credential replacement is open", async () => {
    const user = userEvent.setup();
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [jobItem("job:first")])
    }));
    const runJobDescriptionUpdate = vi.fn();
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobDescriptionUpdate
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    await user.clear(screen.getByLabelText("Human description"));
    await user.type(screen.getByLabelText("Human description"), "New label");
    const detachedSave = screen.getByRole("button", {
      name: "Save description"
    });

    await user.click(screen.getByRole("button", { name: "Replace" }));
    expect((detachedSave as HTMLButtonElement).disabled).toBe(true);
    (detachedSave as HTMLButtonElement).disabled = false;
    fireEvent.click(detachedSave);

    expect(runJobDescriptionUpdate).not.toHaveBeenCalled();
  });

  it("does not clear a newer Job selection when an older refresh completes", async () => {
    const user = userEvent.setup();
    let resolveRefresh!: (result: JobListResult) => void;
    const runJobList = vi
      .fn<() => Promise<JobListResult>>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse("project:alpha", [
          jobItem("job:first"),
          jobItem("job:second")
        ])
      })
      .mockImplementationOnce(
        () => new Promise((resolve) => { resolveRefresh = resolve; })
      );
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ runJobList }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(screen.getByLabelText(/job:second/));

    resolveRefresh({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [jobItem("job:second")])
    });

    await waitFor(() => expect(screen.getByText("1 Job shown.")).toBeTruthy());
    expect((screen.getByLabelText(/job:second/) as HTMLInputElement).checked).toBe(true);
  });

  it("cancels the selected Job and does not regress it on a stale refresh", async () => {
    const user = userEvent.setup();
    const listed = jobItem("job:first");
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [listed])
    }));
    const runJobCancellation = vi.fn(async (): Promise<JobCancellationResult> => ({
      status: "committed",
      httpStatus: 201,
      response: validJobCancellationResponse("job:first")
    }));
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobCancellation
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    expect(screen.getByText(/does not stop a provider process already running/)).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "Replace" }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
    await user.click(screen.getByRole("button", { name: /Confirm cancellation for job:first/ }));

    await waitFor(() => expect(screen.getByText(/Job cancelled/)).toBeTruthy());
    expect(runJobCancellation).toHaveBeenCalledWith({
      signedRequest: expect.objectContaining({
        method: "PUT",
        url: "https://api.example.test/v1/jobs/job:first/cancellation",
        headers: expect.objectContaining({
          "Signature-Input": expect.stringContaining('"@method" "@authority" "@path" "@query"')
        })
      }),
      expectedApiOrigin: "https://api.example.test",
      expectedActorRef: "principal:nmr-dev",
      signal: expect.any(AbortSignal)
    });
    expect((screen.getByLabelText(/job:first/) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText(/Status: Cancelled/)).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "Replace" }) as HTMLButtonElement)
        .disabled
    ).toBe(false);

    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await waitFor(() => expect(runJobList).toHaveBeenCalledTimes(2));
    expect(screen.getByText(/Status: Cancelled/)).toBeTruthy();
  });

  it("rejects a detached Cancel command after lifecycle evidence changes", async () => {
    const user = userEvent.setup();
    const runJobList = vi
      .fn<() => Promise<JobListResult>>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse("project:alpha", [jobItem("job:first")])
      })
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse("project:alpha", [
          { ...jobItem("job:first"), state: "cancelled" }
        ])
      });
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    const staleCancel = screen.getByRole("button", { name: "Cancel Job" });

    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await screen.findByText(/This Job is cancelled/);
    fireEvent.click(staleCancel);

    expect(screen.queryByText(/Cancellation for job:first/)).toBeNull();
  });

  it("locks Project scope and rejects duplicate cancellation confirmation commands", async () => {
    const user = userEvent.setup();
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [jobItem("job:first")])
    }));
    const runJobCancellation = vi.fn(
      () => new Promise<JobCancellationResult>(() => {})
    );
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobCancellation
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    expect(projectScopeSelect().disabled).toBe(true);
    const confirm = screen.getByRole("button", {
      name: /Confirm cancellation for job:first/
    });
    await user.click(confirm);
    fireEvent.click(confirm);
    await waitFor(() => expect(runJobCancellation).toHaveBeenCalledOnce());
  });

  it("guards recovery before handing off a Job-cancellation request", async () => {
    const user = userEvent.setup();
    let handoffWasGuarded = false;
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [jobItem("job:first")])
    }));
    const runJobCancellation = vi.fn(async (): Promise<JobCancellationResult> => {
      const unload = new Event("beforeunload", { cancelable: true });
      handoffWasGuarded = !window.dispatchEvent(unload) && unload.defaultPrevented;
      return {
        status: "committed",
        httpStatus: 201,
        response: validJobCancellationResponse("job:first")
      };
    });
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobCancellation
    }} />);

    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", {
      name: /Confirm cancellation for job:first/
    }));

    await waitFor(() => expect(runJobCancellation).toHaveBeenCalledOnce());
    expect(handoffWasGuarded).toBe(true);
    await waitFor(() => expect(screen.getByText(/Job cancelled/)).toBeTruthy());
    const settledUnload = new Event("beforeunload", { cancelable: true });
    expect(window.dispatchEvent(settledUnload)).toBe(true);
    expect(settledUnload.defaultPrevented).toBe(false);
  });

  it("does not confirm cancellation from a stale or incomplete Job page", async () => {
    const user = userEvent.setup();
    let resolveRefresh!: (result: JobListResult) => void;
    const runJobList = vi
      .fn<() => Promise<JobListResult>>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse("project:alpha", [jobItem("job:first")])
      })
      .mockImplementationOnce(
        () => new Promise((resolve) => { resolveRefresh = resolve; })
      );
    const runJobCancellation = vi.fn();
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobCancellation
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    const confirm = screen.getByRole("button", {
      name: /Confirm cancellation for job:first/
    }) as HTMLButtonElement;

    await user.click(screen.getByRole("button", { name: "List jobs" }));
    expect(confirm.disabled).toBe(true);
    resolveRefresh({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse(
        "project:alpha",
        [jobItem("job:second")],
        testJobListCursor("job_page_two")
      )
    });

    await waitFor(() => expect(screen.getByText("1 Job shown.")).toBeTruthy());
    expect(confirm.disabled).toBe(true);
    await user.click(confirm);
    expect(runJobCancellation).not.toHaveBeenCalled();
  });

  it("settles an overlapping Job refresh when cancellation commits", async () => {
    const user = userEvent.setup();
    let resolveRefresh!: (result: JobListResult) => void;
    let resolveCancellation!: (result: JobCancellationResult) => void;
    const listed = jobItem("job:first");
    const other = jobItem("job:second");
    const runJobList = vi
      .fn<() => Promise<JobListResult>>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse("project:alpha", [listed, other])
      })
      .mockImplementationOnce(
        () => new Promise((resolve) => { resolveRefresh = resolve; })
      );
    const runJobCancellation = vi.fn(
      () => new Promise<JobCancellationResult>((resolve) => {
        resolveCancellation = resolve;
      })
    );
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobCancellation
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", { name: /Confirm cancellation for job:first/ }));
    await waitFor(() => expect(runJobCancellation).toHaveBeenCalledOnce());
    const refreshJobs = screen.getByRole("button", { name: "List jobs" });
    await user.click(refreshJobs);
    const competingFocus = document.createElement("button");
    document.body.append(competingFocus);
    competingFocus.focus();
    competingFocus.remove();
    expect(document.activeElement).toBe(document.body);
    expect(screen.getByText(/Refreshing Jobs/)).toBeTruthy();

    resolveCancellation({
      status: "committed",
      httpStatus: 201,
      response: validJobCancellationResponse("job:first")
    });

    await waitFor(() => expect(screen.getByText(/Job cancelled/)).toBeTruthy());
    expect(screen.queryByText(/Refreshing Jobs/)).toBeNull();
    expect(screen.getByText(/Status: Cancelled/)).toBeTruthy();
    expect(screen.getByText(/Job refresh was interrupted/)).toBeTruthy();
    expect(document.activeElement).toBe(document.body);
    await user.click(screen.getByLabelText(/job:second/));
    expect(screen.queryByRole("button", { name: "Cancel Job" })).toBeNull();

    resolveRefresh({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [listed, other])
    });
    await waitFor(() => expect(runJobList).toHaveBeenCalledTimes(2));
    expect(screen.getByText(/Status: Cancelled/)).toBeTruthy();
  });

  it("blocks cancellation retry throughout credential replacement", async () => {
    const user = userEvent.setup();
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [jobItem("job:first")])
    }));
    const runJobCancellation = vi.fn(async (): Promise<JobCancellationResult> => ({
      status: "unconfirmed",
      cause: "network-error",
      message: "The response was lost."
    }));
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobCancellation
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", {
      name: /Confirm cancellation for job:first/
    }));
    const retry = await screen.findByRole("button", {
      name: "Retry same cancellation"
    }) as HTMLButtonElement;

    await user.click(screen.getByRole("button", { name: "Replace" }));
    expect(retry.disabled).toBe(true);
    expect(screen.getByText(
      "Finish or cancel credential replacement before retrying."
    )).toBeTruthy();
    retry.removeAttribute("disabled");
    fireEvent.click(retry);
    expect(runJobCancellation).toHaveBeenCalledOnce();
    expect(screen.getByText(
      "Finish or cancel credential replacement before retrying."
    )).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(retry.disabled).toBe(false);
    await user.click(retry);
    await waitFor(() => expect(runJobCancellation).toHaveBeenCalledTimes(2));
  });

  it("freshly signs a retry when cancellation is unconfirmed", async () => {
    const user = userEvent.setup();
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [jobItem("job:first")])
    }));
    const runJobCancellation = vi
      .fn<(request: SignedJobCancellationRequest) => Promise<JobCancellationResult>>()
      .mockResolvedValueOnce({
        status: "unconfirmed",
        cause: "network-error",
        message: "The response was lost."
      })
      .mockResolvedValueOnce({
        status: "committed",
        httpStatus: 200,
        response: validJobCancellationResponse("job:first", true)
      });
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobCancellation
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", { name: /Confirm cancellation for job:first/ }));
    await user.click(await screen.findByRole("button", { name: "Retry same cancellation" }));

    await waitFor(() => expect(runJobCancellation).toHaveBeenCalledTimes(2));
    const firstSignatureInput = runJobCancellation.mock.calls[0]![0]
      .signedRequest.headers["Signature-Input"];
    const secondSignatureInput = runJobCancellation.mock.calls[1]![0]
      .signedRequest.headers["Signature-Input"];
    expect(firstSignatureInput).not.toBe(secondSignatureInput);
    expect(screen.getByText(/Cancellation already recorded/)).toBeTruthy();
    expect(
      screen.queryByLabelText("Unresolved Job cancellation evidence")
    ).toBeNull();
  });

  it("preserves earlier uncertainty when retry preparation fails", async () => {
    const user = userEvent.setup();
    let cancellationSignatures = 0;
    const signSigningMaterial = vi.fn(
      async (
        credential: ImportedSigningCredential,
        material: Awaited<ReturnType<typeof buildRfc9421SigningMaterial>>
      ) => {
        if (material.method === "PUT") {
          cancellationSignatures += 1;
          if (cancellationSignatures === 2) {
            throw new Error("private signing failure");
          }
        }
        return signRfc9421SigningMaterial(credential, material);
      }
    );
    const runJobList = vi
      .fn<() => Promise<JobListResult>>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse("project:alpha", [
          jobItem("job:first"),
          jobItem("job:second")
        ])
      })
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse("project:alpha", [
          { ...jobItem("job:first"), state: "cancelled" },
          jobItem("job:second")
        ])
      });
    const runJobCancellation = vi.fn(async (): Promise<JobCancellationResult> => ({
      status: "unconfirmed",
      cause: "network-error",
      message: "The response was lost."
    }));
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      signSigningMaterial,
      runJobList,
      runJobCancellation
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", { name: /Confirm cancellation for job:first/ }));
    await user.click(await screen.findByRole("button", { name: "Retry same cancellation" }));

    await waitFor(() => {
      expect(screen.getByText(/earlier cancellation remains unconfirmed/)).toBeTruthy();
    });
    expect(runJobCancellation).toHaveBeenCalledOnce();
    expect(
      (screen.getByLabelText(
        "Unresolved Job cancellation evidence"
      ) as HTMLTextAreaElement).value
    ).toContain('"cause": "network-error"');
    expect((screen.getByRole("button", { name: "Replace" }) as HTMLButtonElement).disabled)
      .toBe(false);

    await user.click(screen.getByRole("button", { name: "Stop tracking cancellation" }));
    expect(screen.getByText(/No longer retrying this cancellation/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Replace" }) as HTMLButtonElement).disabled)
      .toBe(false);
    expect(screen.queryByRole("button", { name: "Cancel Job" })).toBeNull();
    await user.click(screen.getByLabelText(/job:second/));
    expect(screen.queryByRole("button", { name: "Cancel Job" })).toBeNull();
    expect(screen.getByRole("button", {
      name: "Discard cancellation recovery"
    })).toBeTruthy();
    await user.click(screen.getByLabelText(/job:first/));
    expect(screen.queryByRole("button", { name: "Cancel Job" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Resume same cancellation" }));
    expect(screen.getByRole("button", { name: "Retry same cancellation" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Stop tracking cancellation" }));
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await waitFor(() => expect(runJobList).toHaveBeenCalledTimes(2));
    expect(
      screen.queryByLabelText("Unresolved Job cancellation evidence")
    ).toBeNull();
    await user.click(screen.getByLabelText(/job:second/));
    expect(screen.getByRole("button", { name: "Cancel Job" })).toBeTruthy();
  });

  it("requires explicit recovery discard before a different cancellation", async () => {
    const user = userEvent.setup();
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [
        jobItem("job:first"),
        jobItem("job:second")
      ])
    }));
    const runJobCancellation = vi.fn(async (): Promise<JobCancellationResult> => ({
      status: "unconfirmed",
      cause: "network-error",
      message: "The response was lost."
    }));
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobCancellation
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", {
      name: /Confirm cancellation for job:first/
    }));
    await user.click(await screen.findByRole("button", {
      name: "Stop tracking cancellation"
    }));

    await user.click(screen.getByLabelText(/job:second/));
    expect(screen.queryByRole("button", { name: "Cancel Job" })).toBeNull();
    expect(screen.getByRole("button", {
      name: "Resume same cancellation"
    })).toBeTruthy();
    await user.click(screen.getByRole("button", {
      name: "Discard cancellation recovery"
    }));
    expect(screen.getByRole("button", { name: "Cancel Job" })).toBeTruthy();
    expect(
      (screen.getByLabelText("Request and response details") as HTMLTextAreaElement).value
    ).not.toContain('"cause": "network-error"');
  });

  it("preserves a stopped cancellation when origin change dismisses another confirmation", async () => {
    const user = userEvent.setup();
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [
        jobItem("job:first"),
        jobItem("job:second")
      ])
    }));
    const runJobCancellation = vi.fn(async (): Promise<JobCancellationResult> => ({
      status: "unconfirmed",
      cause: "network-error",
      message: "The response was lost."
    }));
    const { rerender } = render(
      <NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
        runJobList,
        runJobCancellation
      }} />
    );
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", {
      name: /Confirm cancellation for job:first/
    }));
    await user.click(await screen.findByRole("button", {
      name: "Stop tracking cancellation"
    }));
    await user.click(screen.getByLabelText(/job:second/));

    rerender(
      <NmrWorkspace
        runtimeConfig={{ nmrApiOrigin: "https://next-api.example.test" }}
        workspacePorts={{ runJobList, runJobCancellation }}
      />
    );

    const resume = await screen.findByRole("button", {
      name: "Resume same cancellation"
    }) as HTMLButtonElement;
    expect(resume.disabled).toBe(true);
    const restoredOutcome = screen.getByText(
      /No longer retrying this cancellation/
    ).closest('[tabindex="-1"]');
    expect(restoredOutcome).not.toBeNull();
    expect(
      (screen.getByLabelText("Request and response details") as HTMLTextAreaElement).value
    ).toContain('"cause": "network-error"');
  });

  it("settles pinned cancellation evidence when an origin change aborts handoff", async () => {
    const user = userEvent.setup();
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [jobItem("job:first")])
    }));
    const runJobCancellation = vi.fn(
      () => new Promise<JobCancellationResult>(() => {})
    );
    const runAuthenticationVerification = vi.fn(
      async (): Promise<AuthenticationVerificationResult> => ({
        status: "success",
        httpStatus: 204
      })
    );
    const ports = {
      runAuthenticationVerification,
      runJobList,
      runJobCancellation
    };
    const { rerender } = render(
      <NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={ports} />
    );
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", {
      name: /Confirm cancellation for job:first/
    }));
    await waitFor(() => expect(runJobCancellation).toHaveBeenCalledOnce());

    rerender(
      <NmrWorkspace
        runtimeConfig={{ nmrApiOrigin: "https://next-api.example.test" }}
        workspacePorts={ports}
      />
    );
    await user.click(screen.getByRole("button", {
      name: "Verify API authentication"
    }));
    await waitFor(() => expect(runAuthenticationVerification).toHaveBeenCalledOnce());

    expect((await screen.findByLabelText(
      "Unresolved Job cancellation evidence"
    ) as HTMLTextAreaElement).value).toContain('"cause": "stopped-waiting"');
  });

  it("clears a resolved cancellation when API authority changes", async () => {
    const user = userEvent.setup();
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [jobItem("job:first")])
    }));
    const runJobCancellation = vi.fn(async (): Promise<JobCancellationResult> => ({
      status: "committed",
      httpStatus: 201,
      response: validJobCancellationResponse("job:first")
    }));
    const { rerender } = render(
      <NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
        runJobList,
        runJobCancellation
      }} />
    );
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", {
      name: /Confirm cancellation for job:first/
    }));
    const oldReceipt = (await screen.findByText(/Job cancelled/)).closest(
      '[tabindex="-1"]'
    );
    expect(oldReceipt).not.toBeNull();

    rerender(
      <NmrWorkspace
        runtimeConfig={{ nmrApiOrigin: "https://next-api.example.test" }}
        workspacePorts={{ runJobList, runJobCancellation }}
      />
    );

    const lifecycle = await screen.findByRole("region", { name: "Job lifecycle" });
    expect(within(lifecycle).getByText(/Choose a Job/)).toBeTruthy();
    expect(screen.queryByText(/Job cancelled/)).toBeNull();
    expect(oldReceipt?.isConnected).toBe(false);
    expect(document.activeElement).not.toBe(oldReceipt);
  });

  it("preserves a stopped cancellation when refresh dismisses another confirmation", async () => {
    const user = userEvent.setup();
    const runJobList = vi
      .fn<() => Promise<JobListResult>>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse("project:alpha", [
          jobItem("job:first"),
          jobItem("job:second")
        ])
      })
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse("project:alpha", [jobItem("job:first")])
      });
    const runJobCancellation = vi.fn(async (): Promise<JobCancellationResult> => ({
      status: "unconfirmed",
      cause: "network-error",
      message: "The response was lost."
    }));
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobCancellation
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    const refreshJobs = screen.getByRole("button", { name: "List jobs" });
    await user.click(refreshJobs);
    await user.click(await screen.findByLabelText(/job:first/));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", {
      name: /Confirm cancellation for job:first/
    }));
    await user.click(await screen.findByRole("button", {
      name: "Stop tracking cancellation"
    }));
    await user.click(screen.getByLabelText(/job:second/));

    await user.click(screen.getByRole("button", { name: "List jobs" }));
    const competingFocus = document.createElement("button");
    document.body.append(competingFocus);
    competingFocus.focus();
    competingFocus.remove();
    expect(document.activeElement).toBe(document.body);

    expect(await screen.findByRole("button", {
      name: "Resume same cancellation"
    })).toBeTruthy();
    expect(screen.getByText(/No longer retrying this cancellation/)).toBeTruthy();
    expect(screen.getByLabelText(
      "Unresolved Job cancellation evidence"
    )).toBeTruthy();
    expect(document.activeElement).toBe(document.body);
  });

  it("starts a different cancellation only after explicit recovery discard", async () => {
    const user = userEvent.setup();
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [
        jobItem("job:first"),
        jobItem("job:second")
      ])
    }));
    const runJobCancellation = vi
      .fn<() => Promise<JobCancellationResult>>()
      .mockResolvedValueOnce({
        status: "unconfirmed",
        cause: "network-error",
        message: "The first response was lost."
      })
      .mockImplementationOnce(() => new Promise(() => {}));
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobCancellation
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", {
      name: /Confirm cancellation for job:first/
    }));
    await user.click(await screen.findByRole("button", {
      name: "Stop tracking cancellation"
    }));
    await user.click(screen.getByLabelText(/job:second/));
    await user.click(screen.getByRole("button", {
      name: "Discard cancellation recovery"
    }));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));

    await user.click(screen.getByRole("button", {
      name: /Confirm cancellation for job:second/
    }));

    await waitFor(() => expect(runJobCancellation).toHaveBeenCalledTimes(2));
    expect(screen.getByRole("button", { name: "Stop waiting" })).toBeTruthy();
    expect(screen.queryByRole("button", {
      name: "Resume same cancellation"
    })).toBeNull();
    expect(screen.queryByLabelText(
      "Unresolved Job cancellation evidence"
    )).toBeNull();
    expect(
      (screen.getByLabelText("Request and response details") as HTMLTextAreaElement).value
    ).not.toContain('"cause": "network-error"');
  });

  it("resolves evidence when tracking stops during a pending Job refresh", async () => {
    const user = userEvent.setup();
    let resolveRefresh!: (result: JobListResult) => void;
    const runJobList = vi
      .fn<() => Promise<JobListResult>>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse("project:alpha", [jobItem("job:first")])
      })
      .mockImplementationOnce(
        () => new Promise((resolve) => { resolveRefresh = resolve; })
      );
    const runJobCancellation = vi.fn(async (): Promise<JobCancellationResult> => ({
      status: "unconfirmed",
      cause: "network-error",
      message: "The response was lost."
    }));
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobCancellation
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", {
      name: /Confirm cancellation for job:first/
    }));
    await screen.findByRole("button", { name: "Retry same cancellation" });

    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(screen.getByRole("button", {
      name: "Stop tracking cancellation"
    }));
    resolveRefresh({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [
        { ...jobItem("job:first"), state: "cancelled" }
      ])
    });

    await waitFor(() => {
      expect(
        screen.queryByLabelText("Unresolved Job cancellation evidence")
      ).toBeNull();
    });
    expect(screen.queryByRole("button", {
      name: "Resume same cancellation"
    })).toBeNull();
  });

  it("distinguishes lifecycle confirmation from receipt recovery", async () => {
    const user = userEvent.setup();
    let resolveRefresh!: (result: JobListResult) => void;
    const runJobList = vi
      .fn<() => Promise<JobListResult>>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse("project:alpha", [jobItem("job:first")])
      })
      .mockImplementationOnce(
        () => new Promise((resolve) => { resolveRefresh = resolve; })
      );
    const runJobCancellation = vi.fn(async (): Promise<JobCancellationResult> => ({
      status: "unconfirmed",
      cause: "network-error",
      message: "The response was lost."
    }));
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobCancellation
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", {
      name: /Confirm cancellation for job:first/
    }));
    await screen.findByRole("button", { name: "Retry same cancellation" });

    await user.click(screen.getByRole("button", {
      name: "Stop tracking cancellation"
    }));
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(screen.getByRole("button", {
      name: "Resume same cancellation"
    }));
    resolveRefresh({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [
        { ...jobItem("job:first"), state: "cancelled" },
        jobItem("job:second")
      ])
    });

    await user.click(await screen.findByLabelText(/job:second/));
    expect(await screen.findByText(
      /Jobs confirms this Job is cancelled/
    )).toBeTruthy();
    expect(screen.getByRole("button", {
      name: "Retry to recover receipt"
    })).toBeTruthy();
    expect(screen.getByLabelText(
      "Unresolved Job cancellation evidence"
    )).toBeTruthy();
    expect(screen.getByText(
      /clears the retained unresolved request evidence/
    )).toBeTruthy();
    const lifecycle = screen.getByRole("region", { name: "Job lifecycle" });
    await user.click(screen.getByRole("button", {
      name: "Accept cancelled state without receipt"
    }));
    await waitFor(() => {
      expect(screen.queryByLabelText(
        "Unresolved Job cancellation evidence"
      )).toBeNull();
    });
    expect(document.activeElement).toBe(lifecycle);
  });

  it("does not reconcile cancellation evidence from another API origin", async () => {
    const user = userEvent.setup();
    const runJobList = vi
      .fn<() => Promise<JobListResult>>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse("project:alpha", [jobItem("job:first")])
      })
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse("project:alpha", [
          { ...jobItem("job:first"), state: "cancelled" }
        ])
      });
    const runJobCancellation = vi.fn(async (): Promise<JobCancellationResult> => ({
      status: "unconfirmed",
      cause: "network-error",
      message: "The response was lost."
    }));
    const { rerender } = render(
      <NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
        runJobList,
        runJobCancellation
      }} />
    );
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", {
      name: /Confirm cancellation for job:first/
    }));
    await screen.findByRole("button", { name: "Retry same cancellation" });
    rerender(
      <NmrWorkspace
        runtimeConfig={{ nmrApiOrigin: "https://other-api.example.test" }}
        workspacePorts={{ runJobList, runJobCancellation }}
      />
    );
    await screen.findByText("Ready");
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await screen.findByRole("button", { name: "List jobs" });
    expect(screen.getByText(/Status: Cancelled/)).toBeTruthy();
    expect(screen.queryByRole("button", {
      name: "Accept cancelled state without receipt"
    })).toBeNull();

    rerender(
      <NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
        runJobList,
        runJobCancellation
      }} />
    );
    await screen.findByText("Ready");
    expect(screen.getByRole("button", {
      name: "Retry same cancellation"
    })).toBeTruthy();
    expect(screen.getByLabelText(
      "Unresolved Job cancellation evidence"
    )).toBeTruthy();
  });

  it("retains signed request evidence when the cancellation port throws", async () => {
    const user = userEvent.setup();
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [jobItem("job:first")])
    }));
    const runJobCancellation = vi.fn(async () => {
      throw new Error("private transport detail");
    });
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobCancellation
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", { name: /Confirm cancellation for job:first/ }));

    await screen.findByRole("button", { name: "Retry same cancellation" });
    const details = (
      screen.getByLabelText("Request and response details") as HTMLTextAreaElement
    ).value;
    expect(details).toContain('"owner": "job-cancellation"');
    expect(details).toContain('"cause": "port-failure"');
    expect(details).not.toContain("private transport detail");
  });

  it("requires the original principal to retry an unconfirmed cancellation", async () => {
    const user = userEvent.setup();
    let importCount = 0;
    const importClientSigningJson = vi.fn(async (jsonText: string) => {
      const imported = await importClientSigningJsonImpl(jsonText);
      importCount += 1;
      return importCount === 2
        ? {
            ...imported,
            credentialId: "credential:nmr-run-ed25519",
            principalRef: testPrincipalRef("principal:nmr-run"),
            publicKeyFingerprint: `sha256:${"f".repeat(64)}`
          }
        : imported;
    });
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [jobItem("job:first")])
    }));
    const runJobCancellation = vi.fn<
      (_request: SignedJobCancellationRequest) => Promise<JobCancellationResult>
    >(async () => ({
      status: "unconfirmed",
      cause: "network-error",
      message: "The response was lost."
    }));
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      importClientSigningJson,
      runJobList,
      runJobCancellation
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", {
      name: /Confirm cancellation for job:first/
    }));
    await screen.findByRole("button", { name: "Retry same cancellation" });
    const evidenceBeforeReplacement = (
      screen.getByLabelText("Request and response details") as HTMLTextAreaElement
    ).value;

    await replaceCredential(user);

    expect(screen.queryByRole("button", {
      name: "Resume same cancellation"
    })).toBeNull();
    expect((
      screen.getByLabelText("Request and response details") as HTMLTextAreaElement
    ).value).toBe(evidenceBeforeReplacement);
    const blockedRetry = screen.getByRole("button", {
      name: "Retry same cancellation"
    }) as HTMLButtonElement;
    expect(blockedRetry.disabled).toBe(true);
    expect(screen.getByText(/signed as/).textContent).toContain(
      "principal:nmr-dev"
    );
    await user.click(blockedRetry);
    expect(runJobCancellation).toHaveBeenCalledOnce();

    await replaceCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", {
      name: "Retry same cancellation"
    }));
    await waitFor(() => expect(runJobCancellation).toHaveBeenCalledTimes(2));
    expect(runJobCancellation.mock.calls.map(([request]) =>
      request.expectedActorRef
    )).toEqual(["principal:nmr-dev", "principal:nmr-dev"]);
  });

  it("does not let a rejected retry erase an earlier unconfirmed cancellation", async () => {
    const user = userEvent.setup();
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [jobItem("job:first")])
    }));
    const runJobCancellation = vi
      .fn<(request: SignedJobCancellationRequest) => Promise<JobCancellationResult>>()
      .mockResolvedValueOnce({
        status: "unconfirmed",
        cause: "network-error",
        message: "The response was lost."
      })
      .mockResolvedValueOnce({
        status: "rejected",
        cause: "authentication-failure",
        httpStatus: 401,
        problem: { status: 401, title: "Authentication failed" },
        problemSource: "problem-json"
      });
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobCancellation
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", { name: /Confirm cancellation for job:first/ }));
    await user.click(await screen.findByRole("button", { name: "Retry same cancellation" }));

    await waitFor(() => {
      expect(screen.getByText(/earlier cancellation remains unconfirmed/)).toBeTruthy();
    });
    expect(screen.getByText(/retry was rejected with HTTP 401/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry same cancellation" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Cancel Job" })).toBeNull();
    expect(screen.queryByText(/signing credential was not accepted/)).toBeNull();
    const retained = screen.getByLabelText(
      "Unresolved Job cancellation evidence"
    ) as HTMLTextAreaElement;
    expect(retained.value).toContain('"cause": "network-error"');
    const latest = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    expect(latest.value).toContain('"status": 401');
    expect(latest.value).toContain('"summary": "Authentication failed"');
  });

  it("settles an aborted cancellation retry without overwriting its anchor", async () => {
    const user = userEvent.setup();
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [jobItem("job:first")])
    }));
    const runJobCancellation = vi
      .fn<() => Promise<JobCancellationResult>>()
      .mockResolvedValueOnce({
        status: "unconfirmed",
        cause: "network-error",
        message: "The response was lost."
      })
      .mockImplementationOnce(() => new Promise(() => {}));
    const runAuthenticationVerification = vi.fn(
      async (): Promise<AuthenticationVerificationResult> => ({
        status: "success",
        httpStatus: 204
      })
    );
    const ports = {
      runAuthenticationVerification,
      runJobList,
      runJobCancellation
    };
    const { rerender } = render(
      <NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={ports} />
    );
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", {
      name: /Confirm cancellation for job:first/
    }));
    await user.click(await screen.findByRole("button", {
      name: "Retry same cancellation"
    }));
    await waitFor(() => expect(runJobCancellation).toHaveBeenCalledTimes(2));

    rerender(
      <NmrWorkspace
        runtimeConfig={{ nmrApiOrigin: "https://next-api.example.test" }}
        workspacePorts={ports}
      />
    );
    await user.click(screen.getByRole("button", {
      name: "Verify API authentication"
    }));
    await waitFor(() => expect(runAuthenticationVerification).toHaveBeenCalledOnce());

    expect((await screen.findByLabelText(
      "Unresolved Job cancellation evidence"
    ) as HTMLTextAreaElement).value).toContain('"cause": "network-error"');
    expect((screen.getByLabelText(
      "Latest Job cancellation attempt details"
    ) as HTMLTextAreaElement).value).toContain('"cause": "stopped-waiting"');
  });

  it("keeps both cancellation attempts when a read takes developer focus", async () => {
    const user = userEvent.setup();
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [jobItem("job:first")])
    }));
    const runJobCancellation = vi
      .fn<() => Promise<JobCancellationResult>>()
      .mockResolvedValueOnce({
        status: "unconfirmed",
        cause: "network-error",
        message: "The original response was lost."
      })
      .mockImplementationOnce(() => new Promise(() => {}));
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobCancellation
    }} />);

    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", {
      name: /Confirm cancellation for job:first/
    }));
    await user.click(await screen.findByRole("button", {
      name: "Retry same cancellation"
    }));
    await waitFor(() => expect(runJobCancellation).toHaveBeenCalledTimes(2));
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await waitFor(() => expect(runJobList).toHaveBeenCalledTimes(2));
    await user.click(screen.getByRole("button", { name: "Stop waiting" }));

    const retained = screen.getByLabelText(
      "Unresolved Job cancellation evidence"
    ) as HTMLTextAreaElement;
    expect(retained.value).toContain('"cause": "network-error"');
    expect(retained.value).not.toContain('"cause": "stopped-waiting"');
    const latestRetry = screen.getByLabelText(
      "Latest Job cancellation attempt details"
    ) as HTMLTextAreaElement;
    expect(latestRetry.value).toContain('"cause": "stopped-waiting"');
    const current = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    expect(current.value).toContain("/v1/jobs?");
    expect(current.value).not.toContain('"cause": "stopped-waiting"');
  });

  it("can cancel local cancellation preparation without inventing uncertainty", async () => {
    const user = userEvent.setup();
    let releaseCancellationSigning!: () => void;
    const signSigningMaterial = vi.fn(
      async (
        credential: ImportedSigningCredential,
        material: Awaited<ReturnType<typeof buildRfc9421SigningMaterial>>
      ) => {
        if (material.method === "PUT") {
          await new Promise<void>((resolve) => {
            releaseCancellationSigning = resolve;
          });
        }
        return signRfc9421SigningMaterial(credential, material);
      }
    );
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [jobItem("job:first")])
    }));
    const runJobCancellation = vi.fn();
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      signSigningMaterial,
      runJobList,
      runJobCancellation
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", { name: /Confirm cancellation for job:first/ }));

    const cancelPreparation = await screen.findByRole("button", {
      name: "Cancel preparation"
    });
    expect(screen.queryByRole("button", { name: "Stop waiting" })).toBeNull();
    expect(document.activeElement).toBe(cancelPreparation);
    await user.click(cancelPreparation);

    expect(runJobCancellation).not.toHaveBeenCalled();
    expect(screen.queryByText(/unconfirmed/)).toBeNull();
    expect(screen.getByRole("button", { name: "Cancel Job" })).toBeTruthy();
    await user.click(screen.getByText("Developer details"));
    expect(screen.queryByText("job-cancellation · preparing request"))
      .toBeNull();
    await act(async () => {
      releaseCancellationSigning();
      await Promise.resolve();
    });
    expect(runJobCancellation).not.toHaveBeenCalled();
  });

  it("does not hand off a cancellation signed for a superseded API origin", async () => {
    const user = userEvent.setup();
    let changeOrigin!: () => void;
    let releaseCancellationSigning!: () => void;
    const signSigningMaterial = vi.fn(
      async (
        credential: ImportedSigningCredential,
        material: Awaited<ReturnType<typeof buildRfc9421SigningMaterial>>
      ) => {
        if (material.method === "PUT") {
          await new Promise<void>((resolve) => {
            releaseCancellationSigning = resolve;
          });
        }
        return signRfc9421SigningMaterial(credential, material);
      }
    );
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [jobItem("job:first")])
    }));
    const runJobCancellation = vi.fn();

    function OriginChangeHarness() {
      const [origin, setOrigin] = useState(RUNTIME_CONFIG.nmrApiOrigin);
      changeOrigin = () => {
        startTransition(() => setOrigin("https://next-api.example.test"));
      };
      return (
        <NmrWorkspace
          runtimeConfig={{ nmrApiOrigin: origin }}
          workspacePorts={{
            signSigningMaterial,
            runJobList,
            runJobCancellation
          }}
        />
      );
    }

    render(<OriginChangeHarness />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", {
      name: /Confirm cancellation for job:first/
    }));
    await screen.findByRole("button", { name: "Cancel preparation" });

    await act(async () => changeOrigin());
    await act(async () => {
      releaseCancellationSigning();
      await Promise.resolve();
    });

    expect(runJobCancellation).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Stop waiting" })).toBeNull();
  });

  it("does not hand off cancellation after Job authority becomes retained", async () => {
    const user = userEvent.setup();
    let releaseCancellationSigning!: () => void;
    const signSigningMaterial = vi.fn(
      async (
        credential: ImportedSigningCredential,
        material: Awaited<ReturnType<typeof buildRfc9421SigningMaterial>>
      ) => {
        if (material.method === "PUT") {
          await new Promise<void>((resolve) => {
            releaseCancellationSigning = resolve;
          });
        }
        return signRfc9421SigningMaterial(credential, material);
      }
    );
    const runJobList = vi
      .fn<() => Promise<JobListResult>>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse("project:alpha", [jobItem("job:first")])
      })
      .mockImplementationOnce(() => new Promise(() => {}));
    const runJobCancellation = vi.fn();
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      signSigningMaterial,
      runJobList,
      runJobCancellation
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", {
      name: /Confirm cancellation for job:first/
    }));
    await screen.findByRole("button", { name: "Cancel preparation" });

    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await act(async () => {
      releaseCancellationSigning();
      await Promise.resolve();
    });

    expect(runJobCancellation).not.toHaveBeenCalled();
    expect(await screen.findByText(
      /Cancellation authority changed before request handoff/
    )).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Stop waiting" })).toBeNull();
  });

  it("stops waiting locally without claiming the cancellation stopped", async () => {
    const user = userEvent.setup();
    let cancellationSignal: AbortSignal | undefined;
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [jobItem("job:first")])
    }));
    const runJobCancellation = vi.fn(
      (request: SignedJobCancellationRequest) => {
        cancellationSignal = request.signal;
        return new Promise<JobCancellationResult>(() => {});
      }
    );
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobCancellation
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", { name: /Confirm cancellation for job:first/ }));
    await user.click(await screen.findByRole("button", { name: "Stop waiting" }));

    expect(cancellationSignal?.aborted).toBe(true);
    expect(screen.getByText(/may still have committed/)).toBeTruthy();
    const retry = screen.getByRole("button", { name: "Retry same cancellation" });
    expect(retry).toBeTruthy();
    expect(document.activeElement).toBe(retry);
  });

  it("disarms confirmation when Job selection changes", async () => {
    const user = userEvent.setup();
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [
        jobItem("job:first"),
        jobItem("job:second")
      ])
    }));
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ runJobList }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByLabelText(/job:second/));

    expect(screen.queryByRole("button", { name: /Confirm cancellation for job:first/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Cancel Job" })).toBeTruthy();
  });

  it("keeps cancellation denial distinct from authentication failure", async () => {
    const user = userEvent.setup();
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [jobItem("job:first")])
    }));
    const runJobCancellation = vi.fn(async (): Promise<JobCancellationResult> => ({
      status: "rejected",
      cause: "denied",
      httpStatus: 403,
      problem: { status: 403, title: "Forbidden" },
      problemSource: "problem-json",
      contractIssues: ["cache-control"]
    }));
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobCancellation
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", { name: /Confirm cancellation for job:first/ }));

    await waitFor(() => {
      expect(screen.getByText(/Cancellation was not permitted/)).toBeTruthy();
    });
    expect(screen.getByText(/This request did not cancel the Job/)).toBeTruthy();
    expect(screen.queryByText(/signing credential was not accepted/)).toBeNull();
    expect(screen.getByRole("button", { name: "Cancel Job" })).toBeTruthy();
    expect(
      (screen.getByLabelText("Request and response details") as HTMLTextAreaElement)
        .value
    ).toContain('"contractIssues": [\n      "cache-control"');
  });

  it("commits cancellation to its captured Job when selection changes in flight", async () => {
    const user = userEvent.setup();
    let resolveCancellation!: (result: JobCancellationResult) => void;
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [
        jobItem("job:first"),
        jobItem("job:second")
      ])
    }));
    const runJobCancellation = vi.fn(
      () => new Promise<JobCancellationResult>((resolve) => {
        resolveCancellation = resolve;
      })
    );
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobCancellation
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", { name: /Confirm cancellation for job:first/ }));
    await waitFor(() => expect(runJobCancellation).toHaveBeenCalledOnce());
    await user.click(screen.getByLabelText(/job:second/));
    const secondSelection = screen.getByLabelText(/job:second/);
    resolveCancellation({
      status: "committed",
      httpStatus: 201,
      response: validJobCancellationResponse("job:first")
    });

    await waitFor(() => expect(screen.getByText(/Job cancelled/)).toBeTruthy());
    expect(document.activeElement).toBe(secondSelection);
    expect((screen.getByLabelText(/job:second/) as HTMLInputElement).checked).toBe(true);
    const firstRow = screen.getByLabelText(/job:first/).closest("label");
    expect(firstRow?.textContent).toContain("Status: Cancelled");
  });

  it("rejects conflicting Job metadata across pages", async () => {
    const user = userEvent.setup();
    const first = jobItem("job:first");
    const runJobList = vi
      .fn<() => Promise<JobListResult>>()
      .mockResolvedValueOnce({ status: "success", httpStatus: 200, response: validJobListResponse("project:alpha", [first], testJobListCursor("page_two")) })
      .mockResolvedValueOnce({ status: "success", httpStatus: 200, response: validJobListResponse("project:alpha", [{ ...first, analysisKindRef: testAnalysisKindRef("conflict") }], null) });
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ runJobList }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByRole("button", { name: "Load more jobs" }));
    await within(screen.getByRole("region", { name: "Job list" }))
      .findByText(/Conflicting Job metadata/);
    expect(
      within(screen.getByRole("region", { name: "Job list" })).getByText(
        /nmr/
      )
    ).toBeTruthy();
    expect(screen.queryByText(/^conflict$/)).toBeNull();
    expectDeveloperAggregationConflict(
      "job-list",
      "Conflicting Job metadata was returned."
    );
  });

  it("rejects a Job operation identity reused across pages", async () => {
    const user = userEvent.setup();
    const first = jobItem("job:first");
    const runJobList = vi
      .fn<() => Promise<JobListResult>>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse(
          "project:alpha",
          [first],
          testJobListCursor("page_two")
        )
      })
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse("project:alpha", [{
          ...jobItem("job:second"),
          operationRef: first.operationRef
        }])
      });
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByRole("button", { name: "Load more jobs" }));

    await within(screen.getByRole("region", { name: "Job list" }))
      .findByText(/Conflicting Job metadata/);
    expect(screen.getByLabelText(/job:first/)).toBeTruthy();
    expect(screen.queryByLabelText(/job:second/)).toBeNull();
  });

  it("signs result list/read requests and exposes only verified content", async () => {
    const user = userEvent.setup();
    const listed = jobItem("job:first");
    const resultRef = testAnalysisResultRef("a".repeat(64));
    const resultItem = {
      analysisResultRef: resultRef,
      providerRef: testProviderRef("provider:one"),
      resultSchemaId: "nmr.result.v1",
      resultFingerprint: FINGERPRINT,
      resultByteLength: 7,
      createdAt: "2026-07-13T10:00:00Z"
    };
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [listed])
    }));
    const runJobAnalysisResultList = vi.fn(async (): Promise<JobAnalysisResultListResult> => ({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID,
        jobRef: TEST_JOB_REFS.first,
        results: [resultItem],
        nextCursor: null
      }
    }));
    const runJobAnalysisResultRead = vi.fn(async (): Promise<JobAnalysisResultReadResult> => ({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA_ID,
        jobRef: TEST_JOB_REFS.first,
        analysisResultRef: resultRef,
        resultSchemaId: resultItem.resultSchemaId,
        resultFingerprint: resultItem.resultFingerprint,
        resultByteLength: 7,
        createdAt: resultItem.createdAt,
        canonicalResultBase64: "eyJ4IjoxfQ=="
      }
    }));
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobAnalysisResultList,
      runJobAnalysisResultRead
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    await user.click(screen.getByRole("button", { name: "Refresh results" }));
    await waitFor(() => expect(screen.getByText("provider:one")).toBeTruthy());
    await user.click(screen.getByRole("button", { name: new RegExp(`Open result ${resultRef} from provider:one`) }));
    await waitFor(() => expect(screen.getByText(/Integrity verified/)).toBeTruthy());
    expect(runJobAnalysisResultList).toHaveBeenCalledWith(expect.objectContaining({
      signedRequest: expect.objectContaining({
        method: "GET",
        url: "https://api.example.test/v1/jobs/job:first/analysis-results?limit=100"
      })
    }));
    expect(runJobAnalysisResultRead).toHaveBeenCalledWith(
      expect.objectContaining({
        signedRequest: expect.objectContaining({
          method: "GET",
          url: `https://api.example.test/v1/jobs/job:first/analysis-results/${resultRef}`
        })
      }),
      expect.objectContaining({ jobRef: TEST_JOB_REFS.first, analysisResultRef: resultRef })
    );
    expect(screen.getByText(/Opaque provider result: 7 bytes verified/)).toBeTruthy();
  });

  it("aborts and suppresses stale result discovery after selecting another Job", async () => {
    const user = userEvent.setup();
    let resolveResults!: (result: JobAnalysisResultListResult) => void;
    let resultSignal: AbortSignal | undefined;
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [jobItem("job:first"), jobItem("job:second")])
    }));
    const runJobAnalysisResultList = vi.fn(async (request: { signal: AbortSignal }): Promise<JobAnalysisResultListResult> => {
      resultSignal = request.signal;
      return new Promise((resolve) => { resolveResults = resolve; });
    });
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ runJobList, runJobAnalysisResultList }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    await user.click(screen.getByRole("button", { name: "Refresh results" }));
    await waitFor(() => expect(runJobAnalysisResultList).toHaveBeenCalledOnce());
    const pendingDetails = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    const pendingSnapshot = JSON.parse(pendingDetails.value);
    expect(pendingSnapshot).toMatchObject({ owner: "result-list", method: "GET" });
    expect(pendingSnapshot).not.toHaveProperty("outcome");
    expect(pendingDetails.value).not.toContain("job:first");
    await user.click(screen.getByLabelText(/job:second/));
    expect(resultSignal?.aborted).toBe(true);
    expect(pendingDetails.value).toBe(
      "The current action has not produced signed request details."
    );
    resolveResults({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID,
        jobRef: TEST_JOB_REFS.first,
        results: [{
          analysisResultRef: testAnalysisResultRef("c".repeat(64)),
          providerRef: testProviderRef("provider:stale"),
          resultSchemaId: "stale",
          resultFingerprint: FINGERPRINT,
          resultByteLength: 1,
          createdAt: "2026-07-13T10:00:00Z"
        }],
        nextCursor: null
      }
    });
    await Promise.resolve();
    expect(screen.queryByText("provider:stale")).toBeNull();
    expect(screen.getByText("Results have not been checked.")).toBeTruthy();
  });

  it("rejects detached result commands after Job authority changes", async () => {
    const user = userEvent.setup();
    const resultRef = testAnalysisResultRef("d".repeat(64));
    const listedResult = {
      analysisResultRef: resultRef,
      providerRef: testProviderRef("provider:one"),
      resultSchemaId: "nmr.result.v1",
      resultFingerprint: FINGERPRINT,
      resultByteLength: 7,
      createdAt: "2026-07-13T10:00:00Z"
    };
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [
        jobItem("job:first"),
        jobItem("job:second")
      ])
    }));
    const runJobAnalysisResultList = vi.fn(
      async (): Promise<JobAnalysisResultListResult> => ({
        status: "success",
        httpStatus: 200,
        response: {
          schemaId: JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID,
          jobRef: TEST_JOB_REFS.first,
          results: [listedResult],
          nextCursor: testAnalysisResultListCursor("page_two")
        }
      })
    );
    const runJobAnalysisResultRead = vi.fn(
      async (): Promise<JobAnalysisResultReadResult> => ({
        status: "network-error",
        message: "Detached read must not run."
      })
    );
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobAnalysisResultList,
      runJobAnalysisResultRead
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    await user.click(screen.getByRole("button", { name: "Refresh results" }));

    const loadMore = await screen.findByRole("button", {
      name: "Load more results"
    });
    const open = screen.getByRole("button", { name: /Open result/ });
    const secondJob = screen.getByLabelText(/job:second/);
    act(() => {
      secondJob.click();
      loadMore.click();
      open.click();
    });

    expect(runJobAnalysisResultList).toHaveBeenCalledOnce();
    expect(runJobAnalysisResultRead).not.toHaveBeenCalled();
  });

  it("admits one pending result read and retains safe evidence on port failure", async () => {
    const user = userEvent.setup();
    const resultRef = testAnalysisResultRef("d".repeat(64));
    const listedResult = {
      analysisResultRef: resultRef,
      providerRef: testProviderRef("provider:one"),
      resultSchemaId: "nmr.result.v1",
      resultFingerprint: FINGERPRINT,
      resultByteLength: 7,
      createdAt: "2026-07-13T10:00:00Z"
    };
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [jobItem("job:first")])
    }));
    const runJobAnalysisResultList = vi.fn(
      async (): Promise<JobAnalysisResultListResult> => ({
        status: "success",
        httpStatus: 200,
        response: {
          schemaId: JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID,
          jobRef: TEST_JOB_REFS.first,
          results: [listedResult],
          nextCursor: null
        }
      })
    );
    let rejectRead!: (reason: unknown) => void;
    const runJobAnalysisResultRead = vi.fn(
      () => new Promise<JobAnalysisResultReadResult>((_resolve, reject) => {
        rejectRead = reject;
      })
    );
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobAnalysisResultList,
      runJobAnalysisResultRead
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    await user.click(screen.getByRole("button", { name: "Refresh results" }));
    const openResult = await screen.findByRole("button", { name: /Open result/ });
    fireEvent.click(openResult);
    fireEvent.click(openResult);
    await waitFor(() => expect(runJobAnalysisResultRead).toHaveBeenCalledOnce());

    const details = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    expect(JSON.parse(details.value)).toMatchObject({
      owner: "result-read",
      method: "GET"
    });
    expect(JSON.parse(details.value)).not.toHaveProperty("outcome");
    expect(details.value).not.toContain(resultRef);
    expect(details.value).not.toContain(FINGERPRINT);

    const privateFailure = `private ${resultRef} ${FINGERPRINT}`;
    rejectRead(new Error(privateFailure));
    await screen.findByText("Selected result could not be read.");
    expect(JSON.parse(details.value).outcome).toEqual({
      kind: "client",
      cause: "port-failure",
      message: "The result-read port failed after signed request handoff."
    });
    expect(details.value).not.toContain(privateFailure);
    expect(screen.getByRole("button", { name: "Retry selected result" })).toBeTruthy();
  });

  it("surfaces the transport response limit without duplicating its size policy", async () => {
    const user = userEvent.setup();
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({ status: "success", httpStatus: 200, response: validJobListResponse("project:alpha", [jobItem("job:first")]) }));
    const runJobAnalysisResultList = vi.fn(async (): Promise<JobAnalysisResultListResult> => ({ status: "response-too-large", httpStatus: 200, message: "Job-analysis-result-list response exceeded the client limit." }));
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ runJobList, runJobAnalysisResultList }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    await user.click(screen.getByRole("button", { name: "Refresh results" }));
    await waitFor(() => expect(
      screen.getByText("Job-analysis-result-list response exceeded the client limit.")
    ).toBeTruthy());
    const details = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    expect(details.value).toContain('"kind": "client"');
    expect(details.value).toContain('"cause": "response-too-large"');
    expect(details.value).toContain('"responseStatus": 200');
    expect(screen.queryByText(/1 MiB/)).toBeNull();
  });

  it("rejects retained-result reads until replacement membership settles", async () => {
    const user = userEvent.setup();
    const resultRef = testAnalysisResultRef("d".repeat(64));
    const listedResult = {
      analysisResultRef: resultRef,
      providerRef: testProviderRef("provider:one"),
      resultSchemaId: "nmr.result.v1",
      resultFingerprint: FINGERPRINT,
      resultByteLength: 7,
      createdAt: "2026-07-13T10:00:00Z"
    };
    let finishRefresh!: (result: JobAnalysisResultListResult) => void;
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [jobItem("job:first")])
    }));
    const runJobAnalysisResultList = vi
      .fn<() => Promise<JobAnalysisResultListResult>>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: {
          schemaId: JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID,
          jobRef: TEST_JOB_REFS.first,
          results: [listedResult],
          nextCursor: null
        }
      })
      .mockImplementationOnce(() => new Promise((resolve) => {
        finishRefresh = resolve;
      }));
    const runJobAnalysisResultRead = vi.fn(
      async (): Promise<JobAnalysisResultReadResult> => ({
        status: "network-error",
        message: "Read failed."
      })
    );
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobAnalysisResultList,
      runJobAnalysisResultRead
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    await user.click(screen.getByRole("button", { name: "Refresh results" }));
    const open = await screen.findByRole("button", { name: /Open result/ }) as HTMLButtonElement;

    await user.click(screen.getByRole("button", { name: "Refresh results" }));
    await waitFor(() => expect(runJobAnalysisResultList).toHaveBeenCalledTimes(2));
    expect(open.disabled).toBe(true);
    open.removeAttribute("disabled");
    await user.click(open);
    expect(runJobAnalysisResultRead).not.toHaveBeenCalled();

    finishRefresh({ status: "network-error", message: "Refresh failed." });
    await screen.findByText("Refresh failed.");
    expect(open.disabled).toBe(false);
    await user.click(open);
    await waitFor(() => expect(runJobAnalysisResultRead).toHaveBeenCalledOnce());
  });

  it("preserves reads across pagination but invalidates them for replacement refresh", async () => {
    const user = userEvent.setup();
    const resultRef = testAnalysisResultRef("e".repeat(64));
    const listedResult = {
      analysisResultRef: resultRef,
      providerRef: testProviderRef("provider:one"),
      resultSchemaId: "nmr.result.v1",
      resultFingerprint: FINGERPRINT,
      resultByteLength: 7,
      createdAt: "2026-07-13T10:00:00Z"
    };
    const readSuccess: JobAnalysisResultReadResult = {
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA_ID,
        jobRef: TEST_JOB_REFS.first,
        analysisResultRef: resultRef,
        resultSchemaId: listedResult.resultSchemaId,
        resultFingerprint: listedResult.resultFingerprint,
        resultByteLength: listedResult.resultByteLength,
        createdAt: listedResult.createdAt,
        canonicalResultBase64: "eyJ4IjoxfQ=="
      }
    };
    let finishPage!: (result: JobAnalysisResultListResult) => void;
    let finishRefresh!: (result: JobAnalysisResultListResult) => void;
    let finishRead!: (result: JobAnalysisResultReadResult) => void;
    const readSignals: AbortSignal[] = [];
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [jobItem("job:first")])
    }));
    const runJobAnalysisResultList = vi
      .fn<() => Promise<JobAnalysisResultListResult>>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: {
          schemaId: JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID,
          jobRef: TEST_JOB_REFS.first,
          results: [listedResult],
          nextCursor: testAnalysisResultListCursor("page_two")
        }
      })
      .mockImplementationOnce(() => new Promise((resolve) => {
        finishPage = resolve;
      }))
      .mockImplementationOnce(() => new Promise((resolve) => {
        finishRefresh = resolve;
      }));
    const runJobAnalysisResultRead = vi.fn(
      (request: { signal: AbortSignal }) => {
        readSignals.push(request.signal);
        return new Promise<JobAnalysisResultReadResult>((resolve) => {
          finishRead = resolve;
        });
      }
    );
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobAnalysisResultList,
      runJobAnalysisResultRead
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    await user.click(screen.getByRole("button", { name: "Refresh results" }));
    await user.click(await screen.findByRole("button", { name: /Open result/ }));
    await waitFor(() => expect(runJobAnalysisResultRead).toHaveBeenCalledOnce());

    const loadMore = screen.getByRole("button", { name: "Load more results" });
    fireEvent.click(loadMore);
    fireEvent.click(loadMore);
    await waitFor(() => expect(runJobAnalysisResultList).toHaveBeenCalledTimes(2));
    expect(readSignals[0]?.aborted).toBe(false);
    finishRead(readSuccess);
    await screen.findByText(/Integrity verified/);
    finishPage({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID,
        jobRef: TEST_JOB_REFS.first,
        results: [],
        nextCursor: null
      }
    });
    await waitFor(() => expect(
      screen.getByText("1 accepted result shown.")
    ).toBeTruthy());

    await user.click(screen.getByRole("button", { name: /Open result/ }));
    await waitFor(() => expect(runJobAnalysisResultRead).toHaveBeenCalledTimes(2));
    await user.click(screen.getByRole("button", { name: "Refresh results" }));
    await waitFor(() => expect(runJobAnalysisResultList).toHaveBeenCalledTimes(3));
    expect(readSignals[1]?.aborted).toBe(true);
    expect(screen.queryByText(/Integrity verified/)).toBeNull();
    finishRead(readSuccess);
    await Promise.resolve();
    expect(screen.queryByText(/Integrity verified/)).toBeNull();
    finishRefresh({ status: "network-error", message: "Refresh failed." });
    await screen.findByText("Refresh failed.");
  });

  it("retains verified result metadata when a full refresh fails", async () => {
    const user = userEvent.setup();
    const resultRef = testAnalysisResultRef("d".repeat(64));
    const listedResult = { analysisResultRef: resultRef, providerRef: testProviderRef("provider:one"), resultSchemaId: "nmr.result.v1", resultFingerprint: FINGERPRINT, resultByteLength: 7, createdAt: "2026-07-13T10:00:00Z" };
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({ status: "success", httpStatus: 200, response: validJobListResponse("project:alpha", [jobItem("job:first")]) }));
    const runJobAnalysisResultList = vi
      .fn<() => Promise<JobAnalysisResultListResult>>()
      .mockResolvedValueOnce({ status: "success", httpStatus: 200, response: { schemaId: JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID, jobRef: TEST_JOB_REFS.first, results: [listedResult], nextCursor: null } })
      .mockResolvedValueOnce({ status: "network-error", message: "Refresh failed." });
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ runJobList, runJobAnalysisResultList }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    await user.click(screen.getByRole("button", { name: "Refresh results" }));
    await waitFor(() => expect(screen.getByText("provider:one")).toBeTruthy());
    await user.click(screen.getByRole("button", { name: "Refresh results" }));
    await waitFor(() => expect(screen.getByText("Refresh failed.")).toBeTruthy());
    expect(screen.getByText("provider:one")).toBeTruthy();
    expect(screen.queryByText("No accepted results yet.")).toBeNull();
  });

  it("rejects conflicting AnalysisResult metadata across full refreshes", async () => {
    const user = userEvent.setup();
    const resultRef = testAnalysisResultRef("d".repeat(64));
    const first = { analysisResultRef: resultRef, providerRef: testProviderRef("provider:one"), resultSchemaId: "nmr.result.v1", resultFingerprint: FINGERPRINT, resultByteLength: 7, createdAt: "2026-07-13T10:00:00Z" };
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({ status: "success", httpStatus: 200, response: validJobListResponse("project:alpha", [jobItem("job:first")]) }));
    const runJobAnalysisResultList = vi
      .fn<() => Promise<JobAnalysisResultListResult>>()
      .mockResolvedValueOnce({ status: "success", httpStatus: 200, response: { schemaId: JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID, jobRef: TEST_JOB_REFS.first, results: [first], nextCursor: null } })
      .mockResolvedValueOnce({ status: "success", httpStatus: 200, response: { schemaId: JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID, jobRef: TEST_JOB_REFS.first, results: [{ ...first, resultFingerprint: testFingerprint("0".repeat(64)) }], nextCursor: null } });
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ runJobList, runJobAnalysisResultList }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    await user.click(screen.getByRole("button", { name: "Refresh results" }));
    await waitFor(() => expect(screen.getByText("provider:one")).toBeTruthy());

    await user.click(screen.getByRole("button", { name: "Refresh results" }));

    const results = within(
      screen.getByRole("region", { name: "Analysis results" })
    );
    await results.findByText(
      "Conflicting metadata was returned for a previously verified AnalysisResult."
    );
    expect(results.getByText("provider:one")).toBeTruthy();
    expect(results.getByLabelText(FINGERPRINT)).toBeTruthy();
    expect(results.queryByText(`sha256:${"0".repeat(64)}`)).toBeNull();
  });

  it("rejects conflicting AnalysisResult metadata across pages", async () => {
    const user = userEvent.setup();
    const resultRef = testAnalysisResultRef("e".repeat(64));
    const first = { analysisResultRef: resultRef, providerRef: testProviderRef("provider:one"), resultSchemaId: "nmr.result.v1", resultFingerprint: FINGERPRINT, resultByteLength: 7, createdAt: "2026-07-13T10:00:00Z" };
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({ status: "success", httpStatus: 200, response: validJobListResponse("project:alpha", [jobItem("job:first")]) }));
    const runJobAnalysisResultList = vi
      .fn<() => Promise<JobAnalysisResultListResult>>()
      .mockResolvedValueOnce({ status: "success", httpStatus: 200, response: { schemaId: JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID, jobRef: TEST_JOB_REFS.first, results: [first], nextCursor: testAnalysisResultListCursor("page_two") } })
      .mockResolvedValueOnce({ status: "success", httpStatus: 200, response: { schemaId: JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID, jobRef: TEST_JOB_REFS.first, results: [{ ...first, providerRef: testProviderRef("provider:conflict") }], nextCursor: null } });
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ runJobList, runJobAnalysisResultList }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    await user.click(screen.getByRole("button", { name: "Refresh results" }));
    await user.click(await screen.findByRole("button", { name: "Load more results" }));
    await within(screen.getByRole("region", { name: "Analysis results" }))
      .findByText("Conflicting metadata was returned for a previously verified AnalysisResult.");
    expect(screen.getByText("provider:one")).toBeTruthy();
    expect(screen.queryByText("provider:conflict")).toBeNull();
    expectDeveloperAggregationConflict(
      "result-list",
      "Conflicting metadata was returned for a previously verified AnalysisResult."
    );
  });

  it("redacts result-read errors and retries the exact selected metadata", async () => {
    const user = userEvent.setup();
    const resultRef = testAnalysisResultRef("f".repeat(64));
    const listedResult = { analysisResultRef: resultRef, providerRef: testProviderRef("provider:one"), resultSchemaId: "nmr.result.v1", resultFingerprint: FINGERPRINT, resultByteLength: 7, createdAt: "2026-07-13T10:00:00Z" };
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({ status: "success", httpStatus: 200, response: validJobListResponse("project:alpha", [jobItem("job:first")]) }));
    const runJobAnalysisResultList = vi.fn(async (): Promise<JobAnalysisResultListResult> => ({ status: "success", httpStatus: 200, response: { schemaId: JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID, jobRef: TEST_JOB_REFS.first, results: [listedResult], nextCursor: null } }));
    const runJobAnalysisResultRead = vi.fn(async (
      _request: unknown,
      _expected: unknown
    ): Promise<JobAnalysisResultReadResult> => ({ status: "problem", httpStatus: 502, problem: { status: 502, title: `Failed ${resultRef}` }, problemSource: "fallback" }));
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ runJobList, runJobAnalysisResultList, runJobAnalysisResultRead }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await user.click(await screen.findByLabelText(/job:first/));
    await user.click(screen.getByRole("button", { name: "Refresh results" }));
    await user.click(await screen.findByRole("button", { name: /Open result/ }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("[redacted]"));
    expect(screen.getByRole("alert").textContent).not.toContain(resultRef);
    await user.click(screen.getByRole("button", { name: "Retry selected result" }));
    await waitFor(() => expect(runJobAnalysisResultRead).toHaveBeenCalledTimes(2));
    expect(runJobAnalysisResultRead.mock.calls[1]?.[1]).toEqual(runJobAnalysisResultRead.mock.calls[0]?.[1]);
  });

  it("rejects signed GET method and URL drift before transport", async () => {
    const user = userEvent.setup();
    const runJobList = vi.fn();
    const signSigningMaterial = vi.fn(async (credential, material) => {
      const signed = await signRfc9421SigningMaterial(credential, material);
      return material.url.includes("/v1/jobs?")
        ? { ...signed, method: "POST" as const, url: `${signed.url}/drift` }
        : signed;
    });
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ signSigningMaterial, runJobList }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "List jobs" }));
    await waitFor(() => expect(screen.getByText("Job list could not be signed.")).toBeTruthy());
    expect(runJobList).not.toHaveBeenCalled();
  });

  it("rejects signed POST URL drift before transport", async () => {
    const user = userEvent.setup();
    const runJobCreate = vi.fn();
    const signSigningMaterial = vi.fn(async (credential, material) => {
      const signed = await signRfc9421SigningMaterial(credential, material);
      return material.method === "POST" ? { ...signed, url: `${signed.url}/drift` } : signed;
    });
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ signSigningMaterial, runJobCreate }} />);
    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Create job" }));
    await waitFor(() => expect(screen.getByText("Job create could not be signed.")).toBeTruthy());
    expect(runJobCreate).not.toHaveBeenCalled();
  });

  it("rejects a wrong-origin Job-create builder before handoff", async () => {
    const user = userEvent.setup();
    const runJobCreate = vi.fn();
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      buildJobCreateUrl: () => "https://other.example.test/v1/jobs",
      runJobCreate
    }} />);
    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Create job" }));

    await waitFor(() => expect(screen.getByText(
      "Job create could not be signed."
    )).toBeTruthy());
    expect(runJobCreate).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", {
      name: "Retry same submission"
    })).toBeNull();
  });

  it("retains and retries an exact failed Project page", async () => {
    const user = userEvent.setup();
    const runProjectList = vi
      .fn<() => Promise<ProjectListResult>>()
      .mockResolvedValueOnce({ status: "success", httpStatus: 200, response: { schemaId: PROJECT_LIST_RESPONSE_SCHEMA_ID, projects: [{ projectRef: testProjectRef("project:alpha") }], nextCursor: testProjectListCursor("page_two") } })
      .mockResolvedValueOnce({ status: "network-error", message: "Project page failed." })
      .mockResolvedValueOnce({ status: "success", httpStatus: 200, response: { schemaId: PROJECT_LIST_RESPONSE_SCHEMA_ID, projects: [{ projectRef: testProjectRef("project:next") }], nextCursor: null } });
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ runProjectList }} />);
    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Load projects" }));
    await waitFor(() => expect(screen.getByLabelText("Project")).toBeTruthy());
    await user.selectOptions(projectScopeSelect(), "project:alpha");
    await user.click(screen.getByRole("button", { name: "Load more projects" }));
    await waitFor(() => expect(screen.getByText("Project page failed.")).toBeTruthy());
    expect(projectScopeSelect().value).toBe("project:alpha");
    await user.click(screen.getByRole("button", { name: "Retry project page" }));
    await waitFor(() => expect(screen.getByRole("option", { name: "project:next" })).toBeTruthy());
    expect(projectScopeSelect().value).toBe("project:alpha");
  });

  it("clears an absent Project only after a paginated refresh is exhaustive", async () => {
    const user = userEvent.setup();
    const runProjectList = vi
      .fn<() => Promise<ProjectListResult>>()
      .mockResolvedValueOnce({ status: "success", httpStatus: 200, response: { schemaId: PROJECT_LIST_RESPONSE_SCHEMA_ID, projects: [{ projectRef: testProjectRef("project:alpha") }], nextCursor: null } })
      .mockResolvedValueOnce({ status: "success", httpStatus: 200, response: { schemaId: PROJECT_LIST_RESPONSE_SCHEMA_ID, projects: [{ projectRef: testProjectRef("project:next") }], nextCursor: testProjectListCursor("page_two") } })
      .mockResolvedValueOnce({ status: "success", httpStatus: 200, response: { schemaId: PROJECT_LIST_RESPONSE_SCHEMA_ID, projects: [{ projectRef: testProjectRef("project:last") }], nextCursor: null } });
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ runProjectList }} />);
    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Load projects" }));
    await waitFor(() => expect(screen.getByLabelText("Project")).toBeTruthy());
    await user.selectOptions(projectScopeSelect(), "project:alpha");
    await user.click(screen.getByRole("button", { name: "Load projects" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Load more projects" })).toBeTruthy());
    expect(projectScopeSelect().value).toBe("project:alpha");
    await user.click(screen.getByRole("button", { name: "Load more projects" }));
    await waitFor(() => expect(projectScopeSelect().value).toBe(""));
    expect(screen.getByText("Job list not run.")).toBeTruthy();
  });

  it("retains and retries AnalysisKind pages with permission-honest copy", async () => {
    const user = userEvent.setup();
    const runAnalysisKindList = vi
      .fn<() => Promise<AnalysisKindListResult>>()
      .mockResolvedValueOnce({ status: "success", httpStatus: 200, response: { schemaId: ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID, projectRef: testProjectRef("project:alpha"), analysisKinds: [{ analysisKindRef: testAnalysisKindRef("first"), name: "First" }], nextCursor: testAnalysisKindListCursor("a2luZA") } })
      .mockResolvedValueOnce({ status: "network-error", message: "Kind page failed." })
      .mockResolvedValueOnce({ status: "success", httpStatus: 200, response: { schemaId: ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID, projectRef: testProjectRef("project:alpha"), analysisKinds: [{ analysisKindRef: testAnalysisKindRef("second"), name: "Second" }], nextCursor: null } });
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ runAnalysisKindList }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await waitFor(() => expect(screen.getByRole("option", { name: "First (first)" })).toBeTruthy());
    const loadMore = screen.getByRole("button", { name: "Load more analysis kinds" });
    fireEvent.click(loadMore);
    fireEvent.click(loadMore);
    await waitFor(() => expect(runAnalysisKindList).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByText("Kind page failed.")).toBeTruthy());
    expect(screen.getByRole("option", { name: "First (first)" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Retry analysis kinds" }));
    await waitFor(() => expect(screen.getByRole("option", { name: "Second (second)" })).toBeTruthy());
    expect(screen.getByText("2 enabled analysis kinds visible.").getAttribute("role"))
      .toBe("status");
  });

  it("rejects an AnalysisKind page for a different Project at ingestion", async () => {
    const user = userEvent.setup();
    const runAnalysisKindList = vi
      .fn<() => Promise<AnalysisKindListResult>>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: {
          schemaId: ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID,
          projectRef: testProjectRef("project:alpha"),
          analysisKinds: [{ analysisKindRef: testAnalysisKindRef("first"), name: "First" }],
          nextCursor: testAnalysisKindListCursor("a2luZA")
        }
      })
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: {
          schemaId: ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID,
          projectRef: testProjectRef("project:other"),
          analysisKinds: [{ analysisKindRef: testAnalysisKindRef("foreign"), name: "Foreign" }],
          nextCursor: null
        }
      });
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ runAnalysisKindList }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await screen.findByRole("button", { name: "Load more analysis kinds" }));

    await within(screen.getByRole("region", { name: "Project scope" }))
      .findByText(/response Project did not match/);
    expect(screen.getByRole("option", { name: "First (first)" })).toBeTruthy();
    expect(screen.queryByRole("option", { name: "Foreign (foreign)" })).toBeNull();
    const details = screen.getByLabelText("Request and response details") as HTMLTextAreaElement;
    expect(JSON.parse(details.value).outcome).toMatchObject({
      cause: "malformed-response",
      responseStatus: 200
    });
  });

  it("rejects a detached AnalysisKind continuation after Project scope changes", async () => {
    const user = userEvent.setup();
    const runAnalysisKindList = vi
      .fn<() => Promise<AnalysisKindListResult>>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: {
          schemaId: ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID,
          projectRef: testProjectRef("project:alpha"),
          analysisKinds: [{ analysisKindRef: testAnalysisKindRef("old"), name: "Old" }],
          nextCursor: testAnalysisKindListCursor("a2luZA")
        }
      })
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: {
          schemaId: ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID,
          projectRef: testProjectRef("project:next"),
          analysisKinds: [{ analysisKindRef: testAnalysisKindRef("current"), name: "Current" }],
          nextCursor: null
        }
      });
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ runAnalysisKindList }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    const stale = await screen.findByRole("button", { name: "Load more analysis kinds" });
    await user.selectOptions(projectScopeSelect(), "project:next");
    await screen.findByRole("option", { name: "Current (current)" });

    fireEvent.click(stale);

    expect(runAnalysisKindList).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("option", { name: "Current (current)" })).toBeTruthy();
    expect(screen.queryByRole("option", { name: "Old (old)" })).toBeNull();
  });

  it("rejects a detached AnalysisKind refresh after Project scope changes", async () => {
    const user = userEvent.setup();
    const runAnalysisKindList = vi
      .fn<() => Promise<AnalysisKindListResult>>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: {
          schemaId: ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID,
          projectRef: testProjectRef("project:alpha"),
          analysisKinds: [],
          nextCursor: null
        }
      })
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: {
          schemaId: ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID,
          projectRef: testProjectRef("project:next"),
          analysisKinds: [{ analysisKindRef: testAnalysisKindRef("current"), name: "Current" }],
          nextCursor: null
        }
      });
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ runAnalysisKindList }} />);
    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Load projects" }));
    await user.selectOptions(await screen.findByLabelText("Project"), "project:alpha");
    const stale = await screen.findByRole("button", { name: "Refresh analysis kinds" });
    await user.selectOptions(projectScopeSelect(), "project:next");
    await screen.findByRole("option", { name: "Current (current)" });

    fireEvent.click(stale);

    expect(runAnalysisKindList).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("option", { name: "Current (current)" })).toBeTruthy();
  });

  it("rejects conflicting AnalysisKind identity facts across pages", async () => {
    const user = userEvent.setup();
    const runAnalysisKindList = vi
      .fn<() => Promise<AnalysisKindListResult>>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: {
          schemaId: ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID,
          projectRef: testProjectRef("project:alpha"),
          analysisKinds: [{ analysisKindRef: testAnalysisKindRef("first"), name: "First" }],
          nextCursor: testAnalysisKindListCursor("a2luZA")
        }
      })
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: {
          schemaId: ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID,
          projectRef: testProjectRef("project:alpha"),
          analysisKinds: [
            { analysisKindRef: testAnalysisKindRef("first"), name: "Conflicting" }
          ],
          nextCursor: null
        }
      });
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runAnalysisKindList
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(screen.getByRole("button", { name: "Load more analysis kinds" }));

    await within(screen.getByRole("region", { name: "Project scope" }))
      .findByText(/Conflicting AnalysisKind metadata/);
    expect(screen.getByRole("option", { name: "First (first)" })).toBeTruthy();
    expect(screen.queryByText("Conflicting")).toBeNull();
    expectDeveloperAggregationConflict(
      "analysis-kind-list",
      "Conflicting AnalysisKind metadata was returned."
    );
  });

  it("rejects conflicting AnalysisKind identity facts on the first page", async () => {
    const user = userEvent.setup();
    const runAnalysisKindList = vi.fn(async (): Promise<AnalysisKindListResult> => ({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID,
        projectRef: testProjectRef("project:alpha"),
        analysisKinds: [
          { analysisKindRef: testAnalysisKindRef("first"), name: "First" },
          { analysisKindRef: testAnalysisKindRef("first"), name: "Conflicting" }
        ],
        nextCursor: null
      }
    }));
    render(<NmrWorkspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runAnalysisKindList
    }} />);
    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Load projects" }));
    await user.selectOptions(await screen.findByLabelText("Project"), "project:alpha");

    await within(screen.getByRole("region", { name: "Project scope" }))
      .findByText(/Conflicting AnalysisKind metadata/);
    expect(screen.queryByRole("option", { name: /first/ })).toBeNull();
  });
});

function getCreateJobSection() {
  return within(screen.getByRole("region", { name: "Create job" }));
}

function expectDeveloperAggregationConflict(owner: string, message: string) {
  const details = screen.getByLabelText(
    "Request and response details"
  ) as HTMLTextAreaElement;
  expect(JSON.parse(details.value)).toMatchObject({
    owner,
    outcome: {
      kind: "client",
      cause: "aggregation-conflict",
      responseStatus: 200,
      message
    }
  });
}

function projectScopeSelect(): HTMLSelectElement {
  return screen.getByLabelText("Project") as HTMLSelectElement;
}

async function selectProjectScope(
  user: ReturnType<typeof userEvent.setup>,
  projectRef = "project:alpha"
) {
  if (screen.queryByLabelText("Project") === null) {
    await user.click(screen.getByRole("button", { name: "Load projects" }));
    await waitFor(() => expect(screen.getByLabelText("Project")).toBeTruthy());
  }
  await user.selectOptions(projectScopeSelect(), projectRef);
  await waitFor(() => expect(screen.getByLabelText("Analysis kind")).toBeTruthy());
}

async function selectAnalysisKind(
  user: ReturnType<typeof userEvent.setup>,
  analysisKindRef = "nmr"
) {
  await user.selectOptions(screen.getByLabelText("Analysis kind"), analysisKindRef);
}

async function enterReadyCredential(user: ReturnType<typeof userEvent.setup>) {
  await enterCredential(user);
  await waitFor(() => {
    expect(screen.getByText("Ready")).toBeTruthy();
  });
}

async function enterCredential(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByLabelText("Credential JSON"));
  await user.paste(CREDENTIAL_JSON);
  await waitFor(() => {
    expect(screen.getAllByText(CREDENTIAL_ID).length).toBeGreaterThan(0);
  });
}

async function replaceCredential(
  user: ReturnType<typeof userEvent.setup>,
  waitForReady = true
) {
  await user.click(screen.getByRole("button", { name: "Replace" }));
  await user.paste(CREDENTIAL_JSON);
  if (waitForReady) {
    await waitFor(() => {
      expect(screen.getByText("Ready")).toBeTruthy();
    });
  }
}

async function toggleVerboseLogging(
  user: ReturnType<typeof userEvent.setup>
) {
  const summary = screen.getByText("Developer details");
  const disclosure = summary.closest("details");
  if (disclosure?.open !== true) {
    await user.click(summary);
  }
  await user.click(screen.getByLabelText("Verbose console logging"));
}

async function enterJobCreateForm(
  user: ReturnType<typeof userEvent.setup>,
  specificationJson = JSON.stringify({ charge: 0, basis: "sto-3g" })
) {
  await enterJobCreateFormWithValues(user, {
    projectRef: testProjectRef("project:alpha"),
    analysisKindRef: testAnalysisKindRef("nmr"),
    specificationJson
  });
}

async function enterJobCreateFormWithValues(
  user: ReturnType<typeof userEvent.setup>,
  values: {
    projectRef: string;
    analysisKindRef: string;
    description?: string;
    specificationJson: string;
  }
) {
  expect((screen.getByLabelText("job_ref") as HTMLInputElement).value).toMatch(
    /^job:[0-9a-f]{32}$/
  );
  await selectProjectScope(user, values.projectRef);
  await selectAnalysisKind(user, values.analysisKindRef);
  fireEvent.change(screen.getByLabelText("Job description"), {
    target: { value: values.description ?? "Proton reference calculation" }
  });
  const specification = screen.getByLabelText(
    "Analysis input (JSON for the current API)"
  ) as HTMLTextAreaElement;
  fireEvent.change(specification, { target: { value: values.specificationJson } });
}

const FINGERPRINT = testFingerprint("a".repeat(64));

function jobItem(jobRef: string): JobListItem {
  return {
    actorRef: testPrincipalRef("principal:one"),
    analysisKindRef: testAnalysisKindRef("nmr"),
    createdAt: "2026-07-13T09:00:00Z",
    description: requireJobDescription(
      "fixture Job description",
      "Proton reference calculation"
    ),
    jobRef: requireJobRef("fixture Job reference", jobRef),
    operationRef: testOperationRef(`operation:${jobRef}`),
    projectRef: testProjectRef("project:alpha"),
    requestFingerprint: FINGERPRINT,
    specificationFingerprint: FINGERPRINT,
    state: "submitted"
  };
}

function validJobListResponse(
  projectRef: string,
  jobs: JobListItem[],
  nextCursor: JobListCursorToken | null = null
): JobListSuccess {
  return {
    schemaId: JOB_LIST_RESPONSE_SCHEMA_ID,
    projectRef: testProjectRef(projectRef),
    jobs,
    nextCursor
  };
}

function validJobCreateResponse(
  overrides: Partial<Extract<JobCreateResult, { status: "committed" }>["response"]> = {}
): Extract<JobCreateResult, { status: "committed" }>["response"] {
  return {
    schemaId: JOB_CREATE_RESPONSE_SCHEMA_ID,
    actorRef: testPrincipalRef("principal:one"),
    analysisKindRef: testAnalysisKindRef("nmr"),
    createdAt: "2026-07-09T12:00:00Z",
    jobRef: TEST_JOB_REFS.one,
    operationRef: testOperationRef("operation:one"),
    projectRef: testProjectRef("project:alpha"),
    replayed: false,
    requestFingerprint: FINGERPRINT,
    specificationFingerprint: testFingerprint("b".repeat(64)),
    ...overrides
  };
}

function validJobCancellationResponse(
  jobRef: string,
  replayed = false
): Extract<JobCancellationResult, { status: "committed" }>["response"] {
  return {
    schemaId: JOB_CANCELLATION_RESPONSE_SCHEMA_ID,
    actorRef: testPrincipalRef("principal:one"),
    cancelledAt: "2026-07-14T11:00:00Z",
    jobRef: requireJobRef("fixture Job reference", jobRef),
    operationRef: testJobCancellationOperationRef(
      `job_cancellation:sha256:${"c".repeat(64)}`
    ),
    replayed,
    requestFingerprint: FINGERPRINT,
    state: "cancelled"
  };
}
