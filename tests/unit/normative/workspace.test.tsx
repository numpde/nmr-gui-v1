import type { JobUploadSetReadResult } from "../../../src/api/job-upload-set";
// @vitest-environment jsdom
import {
  analysisKindRef,
  analysisResultRef,
  executionAttemptRef,
  projectRef,
  providerRef
} from "../helpers/public-api-refs";
import {
  forwardRef,
  startTransition,
  useLayoutEffect,
  useState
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
// Helpers for verifying authentication‑verification UI/state
import {
  expectVerificationSuccess,
  expectNoVerificationSuccess,
} from "../helpers/verification";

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
  JobStateUpdateResult,
  SignedJobStateUpdateRequest
} from "../../../src/api/job-state-update";
import {
  JOB_STATE_UPDATE_RESPONSE_SCHEMA_ID
} from "../../../src/api/job-state-update";
import type {
  JobDeletionResult,
  SignedJobDeletionRequest
} from "../../../src/api/job-deletion";
import type {
  JobCancellationResult,
  SignedJobCancellationRequest
} from "../../../src/api/job-cancellation";
import {
  jobSpecificationFingerprint
} from "../../../src/api/job-specification";
import {
  requireJobDescription
} from "../../../src/api/job-description";
import { requireJobRef } from "../../../src/api/job-ref";
import { requireOperationRef } from "../../../src/api/operation-ref";
import { requirePrincipalRef } from "../../../src/api/principal-ref";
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
import type {
  JobProviderSelectionReadResult,
  SignedJobProviderSelectionReadRequest
} from "../../../src/api/job-provider-selection-read";
import type {
  JobProviderSelectionUpdateResult,
  SignedJobProviderSelectionUpdateRequest
} from "../../../src/api/job-provider-selection-update";
import type { ProjectListResult } from "../../../src/api/project-list";
import {
  ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID
} from "../../../src/api/analysis-kind-list";
import {
  JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID
} from "../../../src/api/job-analysis-result-list";
import {
  JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA_ID
} from "../../../src/api/job-analysis-result-read";
import {
  JOB_CANCELLATION_RESPONSE_SCHEMA_ID
} from "../../../src/api/job-cancellation";
import {
  JOB_CREATE_RESPONSE_SCHEMA_ID
} from "../../../src/api/job-create";
import {
  JOB_DESCRIPTION_UPDATE_RESPONSE_SCHEMA_ID
} from "../../../src/api/job-description-update";
import {
  JOB_LIST_RESPONSE_SCHEMA_ID
} from "../../../src/api/job-list";
import {
  JOB_READ_RESPONSE_SCHEMA_ID
} from "../../../src/api/job-read";
import {
  PROJECT_LIST_RESPONSE_SCHEMA_ID
} from "../../../src/api/project-list";
import type { AnalysisKindListResult } from "../../../src/api/analysis-kind-list";
import type {
  AnalysisProviderListItem,
  AnalysisProviderListResult,
  SignedAnalysisProviderListRequest
} from "../../../src/api/analysis-provider-list";
import type {
  JobAnalysisResultListResult,
  SignedJobAnalysisResultListRequest
} from "../../../src/api/job-analysis-result-list";
import type {
  JobExecutionAttemptListResult,
  SignedJobExecutionAttemptListRequest
} from "../../../src/api/job-execution-attempt-list";
import type { JobAnalysisResultReadResult } from "../../../src/api/job-analysis-result-read";
import {
  buildRfc9421SigningMaterial,
  type Rfc9421SignedRequest,
  signRfc9421SigningMaterial
} from "../../../src/auth/rfc9421-signing";
import { DEVELOPER_REQUEST_HISTORY_LIMIT } from "../../../src/diagnostics/developer-request-ledger";
import {
  importClientSigningJson as importClientSigningJsonImpl,
  type ByteBoundedClientSigningDocumentText,
  type ImportedSigningCredential
} from "../../../src/auth/client-signing-credential";
import {
  CLIENT_SIGNING_CREDENTIAL_ID as CREDENTIAL_ID,
  CLIENT_SIGNING_JSON as CREDENTIAL_JSON,
  CLIENT_SIGNING_PRIVATE_KEY_PEM as PRIVATE_KEY_PEM,
  clientSigningJson
} from "../helpers/client-signing-credential";
import {
  testAnalysisKindListCursor,
  testAnalysisProviderListCursor,
  testAnalysisResultListCursor,
  testExecutionAttemptListCursor,
  testJobListCursor,
  testProjectListCursor
} from "../helpers/list-cursor-token";
import { testResultSchemaId } from "../helpers/result-schema-id";
import { testJobSpecification } from "../helpers/job-specification";
import { testCanonicalBase64 } from "../helpers/canonical-base64";
import type { JobListCursorToken } from "../../../src/api/list-cursor-token";
import {
  Workspace
} from "../helpers/workspace-ports";
import { PanelWorkspaceView } from "../../../src/features/workspace/PanelWorkspace";
import { ColumnWorkspaceView } from "../../../src/features/workspace/ColumnWorkspace";
import { jobProviderSelectionPanelProps } from "../../../src/features/workspace/job-panel-bindings";
import type { WorkspaceViewProps } from "../../../src/features/workspace/workspace-view";
import type { CredentialImportViewHandle } from "../../../src/features/workspace/credential-import-view";

const ReportingPanelView = forwardRef<
  CredentialImportViewHandle,
  WorkspaceViewProps
>(function ReportingPanelView(props, ref) {
  return <>
    <PanelWorkspaceView ref={ref} {...props} />
    <div data-testid="notification-probe">
      {props.snapshot.notifications.map(({ id, message, tone }) => (
        <span key={id} data-tone={tone}>{message}</span>
      ))}
    </div>
  </>;
});

const SelectedUserProjectLoadView = forwardRef<
  CredentialImportViewHandle,
  WorkspaceViewProps
>(function SelectedUserProjectLoadView(props, ref) {
  const credential = props.snapshot.identity.credential;
  return <>
    <PanelWorkspaceView ref={ref} {...props} />
    {credential === null ? null : <button
      type="button"
      onClick={() => props.commands.identity.loadProjectsForCredential(
        credential.credentialId,
        credential.publicKeyFingerprint
      )}
    >Show current user's Projects</button>}
  </>;
});

const testProjectRef = (value: string) =>
  projectRef(value);
const testProject = (value: string) => ({
  projectRef: testProjectRef(value),
  description: value
});
const testOperationRef = (value: string) =>
  requireOperationRef("test operation", value);
const testJobCreateIdentity = (operationRef: string) => ({
  operationRef: testOperationRef(operationRef)
});
const testPrincipalRef = (value: string) =>
  requirePrincipalRef("test principal", value);
const testAnalysisKindRef = (value: string) =>
  analysisKindRef(value);
const testProviderRef = (value: string) =>
  providerRef(value);
const testAnalysisResultRef = (hex: string) =>
  analysisResultRef(`analysis_result:sha256:${hex}`);
const testExecutionAttemptRef = (hex: string) =>
  executionAttemptRef(`execution_attempt:sha256:${hex}`);
const testFingerprint = (hex: string) =>
  requireSha256Fingerprint("test fingerprint", `sha256:${hex}`);

const TEST_JOB_REFS = {
  first: requireJobRef("test Job reference", "job:first"),
  one: requireJobRef("test Job reference", "job:one")
};

const RUNTIME_CONFIG = {
  nmrApiOrigin: "https://api.example.test"
};

function settlePendingCall<Value>(
  settle: ((value: Value) => void) | undefined,
  value: Value,
  operation: string
): void {
  if (settle === undefined) {
    throw new Error(`${operation} did not reach its runner.`);
  }
  settle(value);
}

describe("Workspace credential and signed workflows", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    expectEditableTextControlsToHaveHints();
    cleanup();
    vi.unstubAllGlobals();
  });

  it("keeps a retained Job draft reachable after a real credential change", async () => {
    const user = userEvent.setup();
    const runJobCreate = vi.fn();
    let current: WorkspaceViewProps | undefined;
    const CaptureColumnView = forwardRef<CredentialImportViewHandle, WorkspaceViewProps>(
      function CaptureColumnView(props, ref) {
        current = props;
        return <ColumnWorkspaceView {...props} ref={ref} />;
      }
    );
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} view={CaptureColumnView}
      workspacePorts={{ runJobCreate }} />);

    await user.click(screen.getByLabelText("Use a credential"));
    await user.paste(CREDENTIAL_JSON);
    await waitFor(() => expect(current?.snapshot.identity.credential).not.toBeNull());
    act(() => current?.commands.projectScope.refreshProjects());
    await waitFor(() => expect(current?.snapshot.projectScope.projectDiscovery.status).toBe("success"));
    act(() => current?.commands.projectScope.selectProject(testProjectRef("project:alpha")));
    await waitFor(() => expect(current?.snapshot.projectScope.analysisKindDiscovery.status).toBe("success"));
    act(() => current?.commands.projectScope.selectAnalysisKind(testAnalysisKindRef("nmr")));
    expect(current?.snapshot.projectScope.currentScope?.projectRef).toBe("project:alpha");
    expect(current?.snapshot.projectScope.selectedAnalysisKindRef).toBe("nmr");
    await user.click(screen.getByRole("button", { name: "Add job" }));
    fireEvent.change(screen.getByRole("textbox", { name: "New Job description" }), {
      target: { value: "Retained draft" }
    });
    fireEvent.change(screen.getByRole("textbox", { name: "Analysis input" }), {
      target: { value: "Retained input" }
    });
    expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(false);

    act(() => current?.commands.identity.beginReplacement());
    await user.click(screen.getByLabelText("Use a credential"));
    await user.paste(clientSigningJson({
      credential_ref: "credential:user:key:v1:51375897995b2e790bddd7dc18a1da4da2d987748d174e0b3408846c6c2e9264",
      principal_ref: "principal:user:other-user"
    }));
    await waitFor(() => expect(current?.snapshot.identity.credential?.principalRef)
      .toBe("principal:user:other-user"));
    const submission = screen.getByRole("button", { name: "Select Job submission" });
    expect(submission.getAttribute("aria-pressed")).toBe("false");
    await user.click(submission);
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "New Job description" }).value)
      .toBe("Retained draft");
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Analysis input" }).value)
      .toBe("Retained input");
    expect(current?.snapshot.projectScope.currentScope).toBeUndefined();
    expect(current?.snapshot.projectScope.selectedAnalysisKindRef).toBeNull();
    expect(current?.snapshot.jobCreate.workflow).toMatchObject({
      tag: "editing", draft: { analysisKindSelection: { ref: null } }
    });
    const create = screen.getByRole("button", { name: "Create job" });
    expect(create.getAttribute("aria-disabled")).toBe("true");
    await user.click(create);
    expect(runJobCreate).not.toHaveBeenCalled();
  });

  it("shows credential identity without signing a request or exposing secrets", async () => {
    const user = userEvent.setup();
    const buildSigningMaterial = vi.fn<typeof buildRfc9421SigningMaterial>(buildRfc9421SigningMaterial);
    const { container } = render(
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ buildSigningMaterial }}
      />
    );

    await enterReadyCredential(user);

    const credential = screen.getByRole("region", { name: "Signing" });
    expect(within(credential).getByText("Principal")).toBeTruthy();
    expect(within(credential).getByText("ID")).toBeTruthy();
    expect(within(credential).queryByText("Signing principal")).toBeNull();
    expect(within(credential).queryByText("Credential ID")).toBeNull();
    expect(screen.getByText("principal:user:test-user")).toBeTruthy();
    expect(screen.getByText("oFCDfYUHBYLM9zlLCYiEfMMSy4glm4lImfbyOc8XkaU")).toBeTruthy();
    expect(buildSigningMaterial).not.toHaveBeenCalled();
    expect(
      (screen.getByLabelText("Request and response details") as HTMLTextAreaElement)
        .value
    ).toBe("No signed request details are retained in this tab.");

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
    const runAuthenticationVerification = vi.fn(
      async (): Promise<AuthenticationVerificationResult> => ({
        status: "success",
        httpStatus: 204
      })
    );
    render(
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{
          signSigningMaterial,
          runAuthenticationVerification
        }}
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
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} />);

    await enterReadyCredential(user);

    const jobList = screen.getByRole("region", { name: "Job list" });
    const selectedJob = screen.getByRole("region", { name: "Selected Job" });
    const listJobs = within(jobList).getByRole("button", { name: "Refresh jobs" });
    expect((listJobs as HTMLButtonElement).disabled).toBe(false);
    expect(listJobs.getAttribute("aria-disabled")).toBe("true");
    const descriptionId = listJobs.getAttribute("aria-describedby");
    expect(descriptionId).not.toBeNull();
    const descriptions = Array.from(document.querySelectorAll("[id]"))
      .filter((element) => element.id === descriptionId);
    expect(descriptions).toHaveLength(1);
    expect(descriptions[0]?.textContent).toContain("No project selected.");
    expect(within(selectedJob).getByText("No job selected.")).toBeTruthy();
    expect(within(selectedJob).queryByRole("region", {
      name: "Selected Analysis providers"
    })).toBeNull();
    expect(within(selectedJob).queryByRole("region", {
      name: "Selected Job actions"
    })).toBeNull();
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
      <Workspace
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
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} />);
    const fileInput = screen.getByLabelText("API signing credential JSON") as HTMLInputElement;
    const file = new File([CREDENTIAL_JSON], "signing.private.json", {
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
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} />);
    const credentialJson = screen.getByLabelText(
      "Use a credential"
    ) as HTMLTextAreaElement;
    fireEvent.change(credentialJson, { target: { value: "unrelated paste" } });

    await user.upload(
      screen.getByLabelText("API signing credential JSON"),
      new File([CREDENTIAL_JSON], "unreadable.json")
    );

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toMatch(/could not be loaded|prevented credential loading/);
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
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ importClientSigningJson }}
      />
    );

    expect(screen.getByLabelText("API signing credential JSON")).toBeTruthy();
    const credentialJson = screen.getByLabelText("Use a credential");
    await user.click(credentialJson);

    await user.paste(CREDENTIAL_JSON);

    await waitFor(() => expect(importClientSigningJson).toHaveBeenCalledOnce());
    expect(importClientSigningJson).toHaveBeenCalledWith(CREDENTIAL_JSON);
    await waitFor(() => {
      expect(screen.getAllByText(CREDENTIAL_ID).length).toBeGreaterThan(0);
    });
  });

  it("admits imported auth identity against the public API scalar", async () => {
    const user = userEvent.setup();
    const importClientSigningJson = vi.fn(async (
      jsonText: ByteBoundedClientSigningDocumentText
    ) => ({
      ...await importClientSigningJsonImpl(jsonText),
      principalRef: "not-a-principal-ref"
    }));
    render(
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ importClientSigningJson }}
      />
    );

    await user.click(screen.getByLabelText("Use a credential"));
    await user.paste(CREDENTIAL_JSON);

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toMatch(/could not be loaded|prevented credential loading/);
    });
    expect(screen.queryByText(CREDENTIAL_ID)).toBeNull();
  });

  it("admits only one typed credential import command per edit", async () => {
    const importClientSigningJson = vi.fn(
      () => new Promise<ImportedSigningCredential>(() => {})
    );
    render(
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ importClientSigningJson }}
      />
    );
    fireEvent.change(screen.getByLabelText("Use a credential"), {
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
    expect(importButton.getAttribute("title")).toBe(importButton.getAttribute("aria-label"));
    expect((importButton as HTMLButtonElement).disabled).toBe(true);
    expect(importButton.getAttribute("aria-busy")).toBe("true");
    expect(screen.getByText("Choose a JSON file or paste a credential."))
      .toBeTruthy();
  });

  it("retains invalid pasted JSON without attempting import", async () => {
    const user = userEvent.setup();
    const importClientSigningJson = vi.fn(importClientSigningJsonImpl);
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ importClientSigningJson }} />);
    const credentialJson = screen.getByLabelText(
      "Use a credential"
    ) as HTMLTextAreaElement;
    await user.click(credentialJson);

    await user.paste("not-json");

    expect(importClientSigningJson).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(credentialJson.getAttribute("aria-invalid")).toBe("true");
    expect((screen.getByRole("button", { name: "Import typed JSON" }) as HTMLButtonElement).disabled).toBe(true);
    expect(credentialJson.value).toBe("not-json");
    expect(document.activeElement).toBe(credentialJson);
    expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(false);
    await user.clear(credentialJson);
    expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(true);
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
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ importClientSigningJson }}
      />
    );

    const fileInput = screen.getByLabelText(
      "API signing credential JSON"
    ) as HTMLInputElement;
    await user.upload(
      fileInput,
      new File([CREDENTIAL_JSON], "pending.json", { type: "application/json" })
    );

    const cancel = screen.getByRole("button", { name: "Cancel" });
    expect((cancel as HTMLButtonElement).disabled).toBe(false);
    expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(false);
    await user.click(cancel);

    expect(abortSpy).toHaveBeenCalledTimes(1);
    expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(true);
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
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} />);
    const fileInput = screen.getByLabelText(
      "API signing credential JSON"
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
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ importClientSigningJson }}
      />
    );

    const fileInput = screen.getByLabelText(
      "API signing credential JSON"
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
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} />);
    await enterReadyCredential(user);

    await user.click(screen.getByRole("button", { name: "Replace" }));
    await user.type(screen.getByLabelText("Use a credential"), "not-json");
    await user.click(screen.getByRole("button", { name: "Import typed JSON" }));

    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByLabelText("Use a credential").getAttribute("aria-invalid")).toBe("true");
    expect((screen.getByLabelText("Use a credential") as HTMLTextAreaElement).value)
      .toBe("not-json");
    expect(screen.getByText("principal:user:test-user")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByLabelText("Use a credential")).toBeNull();
    expect(screen.getAllByText(CREDENTIAL_ID).length).toBeGreaterThan(0);
  });

  it("clears and blocks a retained paste after an oversized edit", async () => {
    const user = userEvent.setup();
    const importClientSigningJson = vi.fn(importClientSigningJsonImpl);
    render(
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ importClientSigningJson }}
      />
    );
    const textarea = screen.getByLabelText("Use a credential") as HTMLTextAreaElement;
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
      "The credential could not be loaded.\nThe document exceeds the 64 KiB limit."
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
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ importClientSigningJson }}
      />
    );

    const fileInput = screen.getByLabelText(
      "API signing credential JSON"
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
        "The credential could not be loaded.\nThe document exceeds the 64 KiB limit."
      );
    });
    expect(screen.queryByText("Credential loaded.")).toBeNull();
  });

  // Evicting the active request requires every roundtrip in the bounded history.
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
        <Workspace
          runtimeConfig={{ nmrApiOrigin: origin }}
          workspacePorts={{ runJobCreate, runJobList }}
        />
      );
    }

    render(<OriginChangeHarness />);
    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    runJobList.mockClear();
    await user.click(screen.getByRole("button", { name: "Create job" }));
    await waitFor(() => expect(runJobCreate).toHaveBeenCalledOnce());
    expect(screen.getByRole("button", { name: "Stop waiting" })).toBeTruthy();
    for (let index = 0; index <= DEVELOPER_REQUEST_HISTORY_LIMIT; index += 1) {
      screen.getByRole<HTMLButtonElement>("button", { name: "Refresh jobs" }).focus();
      await user.keyboard("{Enter}");
      await waitFor(() => expect(runJobList).toHaveBeenCalledTimes(index + 1));
    }

    await act(async () => changeOrigin());

    expect(signalAbortedAtParentLayout).toBe(true);
    expect(screen.queryByRole("button", { name: "Stop waiting" })).toBeNull();
    expect(screen.getByText("Submission being recovered")).toBeTruthy();
    expect(developerRequestSnapshots()[0]).toMatchObject({
      owner: "job-list",
      outcome: { kind: "response", status: 200 }
    });

    await act(async () => {
      finishCreate({
        status: "committed",
        httpStatus: 201,
        response: validJobCreateResponse({ replayed: false })
      });
      await Promise.resolve();
    });
    expect(screen.queryByRole("button", {
      name: "Retry same submission"
    })).toBeNull();
    expect(screen.getByText("Submission being recovered")).toBeTruthy();
  }, 15_000);

  it("shows an explicit HTTPS-required state for local HTTP API origins", async () => {
    const user = userEvent.setup();
    render(<Workspace runtimeConfig={{ nmrApiOrigin: "http://127.0.0.1:8000" }} />);

    await enterCredential(user);

    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeTruthy();
    });
  });

  it("shows a safe import error without echoing importer exceptions", async () => {
    const user = userEvent.setup();
    render(
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{
          importClientSigningJson: async () => {
            throw new Error("private PEM and CryptoKey details must stay hidden");
          }
        }}
      />
    );

    fireEvent.change(screen.getByLabelText("Use a credential"), { target: { value: CREDENTIAL_JSON } });
    await user.click(screen.getByRole("button", { name: "Import typed JSON" }));

    await waitFor(() => {
      expect(
        screen.getByText(
          "An unexpected error prevented credential loading. Try importing it again. If the problem continues, contact the workspace operator."
        )
      ).toBeTruthy();
    });
    expect(screen.getByRole("alert").textContent).not.toContain("secret PEM text");
    expect((screen.getByLabelText("Use a credential") as HTMLTextAreaElement).value)
      .toBe(CREDENTIAL_JSON);
  });

  it("cancels a pending import and ignores its eventual result", async () => {
    const user = userEvent.setup();
    let resolveImport!: (credential: ImportedSigningCredential) => void;
    const pendingImport = new Promise<ImportedSigningCredential>((resolve) => {
      resolveImport = resolve;
    });
    const importClientSigningJson = vi.fn(() => pendingImport);
    render(
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ importClientSigningJson }}
      />
    );

    fireEvent.change(screen.getByLabelText("Use a credential"), { target: { value: CREDENTIAL_JSON } });
    await user.click(screen.getByRole("button", { name: "Import typed JSON" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    resolveImport({} as ImportedSigningCredential);
    await waitFor(() => {
      expect(screen.queryByText("Credential loaded.")).toBeNull();
    });
    expect(screen.getByLabelText("API signing credential JSON")).toBeTruthy();
  });

  it("lets a newer credential file supersede an older deferred import", async () => {
    const user = userEvent.setup();
    const replacementJson = clientSigningJson({
      credential_ref: "credential:user:key:v1:51375897995b2e790bddd7dc18a1da4da2d987748d174e0b3408846c6c2e9264",
      principal_ref: "principal:user:other-user"
    });
    const initialCredential = await importClientSigningJsonImpl(CREDENTIAL_JSON);
    let resolveInitial!: (credential: ImportedSigningCredential) => void;
    const importClientSigningJson = vi
      .fn<(
        jsonText: ByteBoundedClientSigningDocumentText
      ) => Promise<ImportedSigningCredential>>()
      .mockImplementationOnce(() => new Promise((resolve) => {
        resolveInitial = resolve;
      }))
      .mockImplementationOnce(importClientSigningJsonImpl);
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      importClientSigningJson
    }} />);

    fireEvent.change(screen.getByLabelText("Use a credential"), {
      target: { value: CREDENTIAL_JSON }
    });
    await user.click(screen.getByRole("button", { name: "Import typed JSON" }));
    await waitFor(() => expect(importClientSigningJson).toHaveBeenCalledOnce());

    fireEvent.change(screen.getByLabelText(
      "API signing credential JSON"
    ), {
      target: {
        files: [new File([replacementJson], "replacement.json")]
      }
    });
    await waitFor(() => expect(importClientSigningJson).toHaveBeenCalledTimes(2));
    await screen.findByText("principal:user:other-user");

    resolveInitial(initialCredential);
    await Promise.resolve();
    expect(screen.queryByText("principal:user:test-user")).toBeNull();
    expect(screen.getByText("principal:user:other-user")).toBeTruthy();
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
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ importClientSigningJson }}
      />
    );

    fireEvent.change(screen.getByLabelText("Use a credential"), { target: { value: CREDENTIAL_JSON } });
    await user.click(screen.getByRole("button", { name: "Import typed JSON" }));
    await waitFor(() => {
      expect(importClientSigningJson).toHaveBeenCalledTimes(1);
    });
    expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(false);

    unmount();
    expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(true);
    resolveImport({} as ImportedSigningCredential);
    await Promise.resolve();

    expect(error).not.toHaveBeenCalled();
  });

  it("retains bounded, redacted request diagnostics without bodies", async () => {
    const user = userEvent.setup();
    const runAuthenticationVerification = vi.fn(async (): Promise<AuthenticationVerificationResult> => ({
      status: "success",
      httpStatus: 204
    }));
    render(
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runAuthenticationVerification }}
      />
    );

    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Verify API authentication" }));

    await expectVerificationSuccess();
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
    expect(screen.getByText(/redacted signed-request records/)).toBeTruthy();
    expect(screen.getByText(/request and response bodies are excluded/)).toBeTruthy();
    expect(screen.getByText("1 / 20 retained")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Refresh projects" }));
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

  // Verify that the API authentication status message is rendered
  // from a successful verification result.
  it("renders authentication verification success status", async () => {
    const user = userEvent.setup();
    const runAuthenticationVerification = vi.fn(async (): Promise<AuthenticationVerificationResult> => ({
      status: "success",
      httpStatus: 204,
    }));
    render(
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runAuthenticationVerification }}
      />
    );

    await enterReadyCredential(user);
    await user.click(
      screen.getByRole("button", { name: "Verify API authentication" })
    );

    await expectVerificationSuccess();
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
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runAuthenticationVerification }}
      />
    );

    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Verify API authentication" }));
    await waitFor(() => {
      expect(screen.getByRole<HTMLButtonElement>("button", { name: "Verify API authentication" }).disabled).toBe(false);
    });

    const details = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    expect(details.value).toContain('"kind": "client"');
    expect(details.value).toContain('"cause": "malformed-response"');
    expect(details.value).toContain('"responseStatus": 204');
  });

  it("clears verification state while retaining request diagnostics", async () => {
    const user = userEvent.setup();
    const runAuthenticationVerification = vi.fn(async (): Promise<AuthenticationVerificationResult> => ({
      status: "success",
      httpStatus: 204
    }));
    render(
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runAuthenticationVerification }}
      />
    );

    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Verify API authentication" }));
    await expectVerificationSuccess();

    await replaceCredential(user);

    expect(developerRequestSnapshot("authentication-verification").outcome)
      .toMatchObject({ kind: "response", status: 204 });
    expect(within(screen.getByRole("region", {
      name: "API authentication"
    })).queryByRole("status")).toBeNull();
    expectNoVerificationSuccess();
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
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runAuthenticationVerification }}
      />
    );

    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Verify API authentication" }));
    await waitFor(() => {
      expect(runAuthenticationVerification).toHaveBeenCalledOnce();
      expect(screen.getByText("Verifying signed request.")).toBeTruthy();
      const verify = screen.getByRole("button", {
        name: "Verify API authentication"
      });
      expect((verify as HTMLButtonElement).disabled).toBe(true);
      expect(verify.getAttribute("aria-busy")).toBe("true");
    });

    await replaceCredential(user);
    settlePendingCall(resolveVerification, {
      status: "success",
      httpStatus: 204
    }, "Authentication verification");

    await waitFor(() => expect(
      developerRequestSnapshot("authentication-verification").outcome
    ).toMatchObject({ kind: "client", cause: "stopped-waiting" }));
    expect(within(screen.getByRole("region", {
      name: "API authentication"
    })).queryByRole("status")).toBeNull();
    expectNoVerificationSuccess();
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
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runAuthenticationVerification }}
      />
    );

    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Verify API authentication" }));
    await waitFor(() => {
      expect(runAuthenticationVerification).toHaveBeenCalledOnce();
      expect(screen.getByText("Verifying signed request.")).toBeTruthy();
    });

    await replaceCredential(user);
    expect(verificationSignal?.aborted).toBe(true);
    settlePendingCall(
      rejectVerification,
      new Error("stale verification failed"),
      "Authentication verification"
    );

    const stoppedRequest = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    expect(stoppedRequest.value).toContain(
      '"owner": "authentication-verification"'
    );
    expect(stoppedRequest.value).toContain('"cause": "stopped-waiting"');
    expect(within(screen.getByRole("region", {
      name: "API authentication"
    })).queryByRole("status")).toBeNull();
    expect(screen.queryByText("stale verification failed")).toBeNull();
  });

  it("keeps successful verification details when project_ref changes", async () => {
    const user = userEvent.setup();
    const runAuthenticationVerification = vi.fn(async (): Promise<AuthenticationVerificationResult> => ({
      status: "success",
      httpStatus: 204
    }));
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [])
    }));
    render(
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runAuthenticationVerification, runJobList }}
      />
    );

    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Verify API authentication" }));
    await expectVerificationSuccess();
    const details = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    expect(details.value).toContain('"owner": "authentication-verification"');
    expect(details.value).toContain('"status": 204');

    await selectProjectScope(user);

    await expectVerificationSuccess();
    const snapshots = developerRequestSnapshots();
    expect(snapshots.find(
      (snapshot) => snapshot.owner === "authentication-verification"
    )?.outcome).toMatchObject({ kind: "response", status: 204 });
    expect(snapshots.find(
      (snapshot) => snapshot.owner === "job-list"
    )?.outcome).toMatchObject({ kind: "response", status: 200 });
    await expectVerificationSuccess();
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
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [])
    }));
    render(
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runAuthenticationVerification, runJobList }}
      />
    );

    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Verify API authentication" }));
    await waitFor(() => {
      expect(runAuthenticationVerification).toHaveBeenCalledOnce();
      expect(screen.getByText("Verifying signed request.")).toBeTruthy();
    });

    await selectProjectScope(user);
    settlePendingCall(resolveVerification, {
      status: "success",
      httpStatus: 204
    }, "Authentication verification");

    await expectVerificationSuccess();
    const snapshots = developerRequestSnapshots();
    expect(snapshots.find(
      (snapshot) => snapshot.owner === "authentication-verification"
    )?.outcome).toMatchObject({ kind: "response", status: 204 });
    expect(snapshots.find(
      (snapshot) => snapshot.owner === "job-list"
    )?.outcome).toMatchObject({ kind: "response", status: 200 });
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
      <Workspace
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
    await waitFor(() => {
      expect(screen.getByText("No jobs.")).toBeTruthy();
    });
    const details = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    expect(details.value).toContain('"owner": "job-list"');

    settlePendingCall(resolveVerification, {
      status: "success",
      httpStatus: 204
    }, "Authentication verification");

    await expectVerificationSuccess();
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
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runJobList, runAuthenticationVerification }}
      />
    );

    await enterReadyCredential(user);
    await selectProjectScope(user);
    await waitFor(() => {
      expect(runJobList).toHaveBeenCalledTimes(1);
    });

    await user.click(screen.getByRole("button", { name: "Verify API authentication" }));
    await expectVerificationSuccess();
    const details = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    expect(details.value).toContain('"owner": "authentication-verification"');

    settlePendingCall(resolveJobList, {
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [])
    }, "Job-list read");

    await waitFor(() => {
      expect(screen.getByText("No jobs.")).toBeTruthy();
    });
    expect(details.value).toContain('"owner": "authentication-verification"');
    expect(details.value).toContain("/v1/authentication/verify");
  });

  it("retains signed request evidence when the job-list port throws", async () => {
    const user = userEvent.setup();
    const privateFailure = "private job-list adapter failure";
    const runJobList = vi.fn().mockRejectedValue(new Error(privateFailure));
    render(
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runJobList }}
      />
    );

    await enterReadyCredential(user);
    await selectProjectScope(user);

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
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList
    }} />);

    await enterReadyCredential(user);
    await selectProjectScope(user);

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
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runAuthenticationVerification }}
      />
    );

    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Verify API authentication" }));
    await waitFor(() => {
      expect(within(screen.getByRole("region", { name: "API authentication" })).getByRole("status").textContent).toMatch(/HTTP 403.*Authorization denied/);
    });
    await user.click(screen.getByRole("button", { name: "Verify API authentication" }));
    await waitFor(() => {
      expect(within(screen.getByRole("region", { name: "API authentication" })).getByRole("status").textContent).toMatch(/HTTP 401.*Invalid signature/);
    });
    await user.click(screen.getByRole("button", { name: "Verify API authentication" }));
    await waitFor(() => {
      expect(within(screen.getByRole("region", { name: "API authentication" })).getByRole("status").textContent).toMatch(/HTTP 401.*Signature expired/);
    });
  });

  it("preserves external Problem details alongside temporary service guidance", async () => {
    const user = userEvent.setup();
    const runAuthenticationVerification = vi.fn(
      async (): Promise<AuthenticationVerificationResult> => ({
        status: "problem",
        httpStatus: 502,
        retryAfterMs: 60_000,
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
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runAuthenticationVerification }}
      />
    );

    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", {
      name: "Verify API authentication"
    }));

    await waitFor(() => {
      expect(within(screen.getByRole("region", { name: "API authentication" })).getByRole("status").textContent).toContain("HTTP 502");
      expect(within(screen.getByRole("region", { name: "API authentication" })).getByRole("status").textContent).toContain(
        "Gateway could not reach the NMR API: The API is unavailable or is not connected to the edge network. Wait at least 60 seconds before retrying."
      );
    });
  });

  it("signs and runs a job list request for the entered project_ref", async () => {
    const user = userEvent.setup();
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [])
    }));
    render(
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runJobList }}
      />
    );

    await enterReadyCredential(user);
    await selectProjectScope(user);

    await waitFor(() => {
      expect(runJobList).toHaveBeenCalledTimes(1);
    });
    expect(runJobList).toHaveBeenCalledWith(
      {
        signedRequest: expect.objectContaining({
          method: "GET",
          url: "https://api.example.test/v1/jobs?project_ref=project%3Aalpha&limit=100",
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
          submitterRef: testPrincipalRef("principal:one"),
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
          state: "open"
        }
      ], testJobListCursor("page_two"))
    }));
    render(
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runJobList }}
      />
    );

    await enterReadyCredential(user);
    await selectProjectScope(user);

    await waitFor(() => {
      expect(screen.getByText("1 job.")).toBeTruthy();
    });
    expect(getJobListRadio("job:one")).toBeTruthy();
    expect(screen.getByTitle("2026-07-09T10:11:12Z")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Load more jobs" })).toBeTruthy();
    expect(screen.queryByText("Next cursor: page_two")).toBeNull();
  });

  it("clears stale job list results when project_ref or credential inputs change", async () => {
    const user = userEvent.setup();
    const runJobList = vi
      .fn<() => Promise<JobListResult>>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse("project:alpha", [jobItem("job:old")])
      })
      .mockImplementationOnce(() => new Promise<JobListResult>(() => {}));
    render(
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runJobList }}
      />
    );

    await enterReadyCredential(user);
    await selectProjectScope(user);
    await waitFor(() => {
      expect(screen.getByText("1 job.")).toBeTruthy();
    });

    await user.selectOptions(projectScopeSelect(), "project:next");
    await waitFor(() => {
      expect(runJobList).toHaveBeenCalledTimes(2);
    });
    expect(screen.getByRole("button", { name: "Refresh jobs" })).toBeTruthy();
    expect(queryJobListRadio("job:old")).toBeNull();
    await replaceCredential(user);
    expect(within(screen.getByRole("region", {
      name: "Job list"
    })).queryByRole("status")).toBeNull();
    expect(screen.getByRole("button", { name: "Refresh jobs" })).toBeTruthy();
    expect(screen.queryByText("No jobs.")).toBeNull();
  });

  it("clears AnalysisKind scope when credential authority changes", async () => {
    const user = userEvent.setup();
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} />);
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

  it("aborts job-list synchronously on project_ref edits and suppresses stale errors", async () => {
    const user = userEvent.setup();
    const requests: Array<{
      signal: AbortSignal;
      reject: (error: Error) => void;
    }> = [];
    const runJobList = vi.fn(
      async (request: SignedJobListRequest): Promise<JobListResult> => {
        return new Promise((_resolve, reject) => {
          requests.push({ signal: request.signal, reject });
        });
      }
    );
    render(
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runJobList }}
      />
    );

    await enterReadyCredential(user);
    await selectProjectScope(user);
    await waitFor(() => {
      expect(runJobList).toHaveBeenCalledTimes(1);
    });

    fireEvent.change(projectScopeSelect(), {
      target: { value: "project:next" }
    });
    expect(requests[0]?.signal.aborted).toBe(true);
    requests[0]?.reject(new Error("stale job-list failed"));

    await waitFor(() => {
      expect(runJobList).toHaveBeenCalledTimes(2);
    });
    expect(screen.getByRole("button", { name: "Refresh jobs" })).toBeTruthy();
    expect(screen.queryByText("stale job-list failed")).toBeNull();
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
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runJobList }}
      />
    );

    await enterReadyCredential(user);
    await selectProjectScope(user, "project:alpha");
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

  it("signs, runs, and reports a fresh job-create request", async () => {
    const user = userEvent.setup();
    let handoffWasGuarded = false;
    const buildSigningMaterial = vi.fn<typeof buildRfc9421SigningMaterial>(buildRfc9421SigningMaterial);
    const signSigningMaterial = vi.fn<typeof signRfc9421SigningMaterial>(signRfc9421SigningMaterial);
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
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{
          buildSigningMaterial,
          signSigningMaterial,
          runJobCreate
        }}
        view={ReportingPanelView}
      />
    );

    await enterReadyCredential(user);
    expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(true);
    await enterJobCreateForm(user);
    const generatedOperationRef = submissionIdentityValue("Operation reference");
    await user.click(screen.getByRole("button", { name: "Create job" }));

    await waitFor(() => {
      expect(runJobCreate).toHaveBeenCalledTimes(1);
    });
    expect(await within(screen.getByTestId("notification-probe")).findByText(
      "Job job:one: Created."
    )).toBeTruthy();
    expect(handoffWasGuarded).toBe(true);
    expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(true);
    const createSigningInput = buildSigningMaterial.mock.calls.find(
      ([input]) => input.method === "POST"
    )?.[0];
    expect(createSigningInput).toMatchObject({
      method: "POST",
      url: "https://api.example.test/v1/jobs",
      credentialId: "credential:user:key:v1:36f4a029d90d54fd38dc088257f68413261cbc7d82bec9d4627592edb885a266",
      contentType: "application/json",
      body: JSON.stringify({
        operation_ref: generatedOperationRef,
        project_ref: "project:alpha",
        analysis_kind_ref: "nmr",
        description: "Proton reference calculation",
        specification: JSON.stringify({ charge: 0, basis: "sto-3g" }),
        state: "closed"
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
            operation_ref: generatedOperationRef,
            project_ref: "project:alpha",
            analysis_kind_ref: "nmr",
            description: "Proton reference calculation",
            specification: JSON.stringify({ charge: 0, basis: "sto-3g" }),
            state: "closed"
          })
        }),
        expectedApiOrigin: "https://api.example.test",
        expectedActorRef: "principal:user:test-user",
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
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ signSigningMaterial, runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Create job" }));

    await waitFor(() => {
      expect(
        visibleNotifications().getByText(
          "Job submission in Project project:alpha: Job creation could not be prepared. No request was sent."
        )
      ).toBeTruthy();
    });
    expect(runJobCreate).not.toHaveBeenCalled();
    const unload = new Event("beforeunload", { cancelable: true });
    expect(window.dispatchEvent(unload)).toBe(false);
    expect(unload.defaultPrevented).toBe(true);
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
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ signSigningMaterial, runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Create job" }));

    await waitFor(() => {
      expect(visibleNotifications().getByText(
        "Job submission in Project project:alpha: Job creation could not be prepared. No request was sent."
      )).toBeTruthy();
    });
    expect(runJobCreate).not.toHaveBeenCalled();
  });

  it("reports that a job-create port failure happened after handoff", async () => {
    const user = userEvent.setup();
    const runJobCreate = vi.fn().mockRejectedValue(
      new Error("private job-create adapter failure")
    );
    const runJobRead = vi.fn(() => new Promise<JobReadResult>(() => undefined));
    render(
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runJobCreate, runJobRead }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Create job" }));

    expect(await findNotification(
      "Job submission in Project project:alpha: The API may have received the submission, but no outcome was received. The Job may have been created. Retry the same submission."
    )).toBeTruthy();
    expect(runJobCreate).toHaveBeenCalledOnce();
  });

  it("does not send another request when retry preparation fails", async () => {
    const user = userEvent.setup();
    const signSigningMaterial = vi.fn<typeof signRfc9421SigningMaterial>(
      signRfc9421SigningMaterial
    );
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "rejected",
      httpStatus: 409,
      problem: { status: 409, title: "Operation conflict" },
      problemSource: "problem-json"
    }));
    render(
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ signSigningMaterial, runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Create job" }));
    const retry = await screen.findByRole("button", {
      name: "Try same submission again"
    });
    expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(false);
    signSigningMaterial.mockRejectedValueOnce(
      new Error("private retry signing failure")
    );
    await user.click(retry);

    expect(await findNotification(
      "Job submission in Project project:alpha: Job creation could not be prepared. No request was sent."
    )).toBeTruthy();
    expect(runJobCreate).toHaveBeenCalledOnce();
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
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ signSigningMaterial, runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateFormWithValues(user, {
      projectRef: testProjectRef("project:alpha"),
      analysisKindRef: "nmr",
      description: "invalid\u0000description",
      specification: "{}"
    });
    expect(screen.queryByText(/null and invalid Unicode characters/)).toBeNull();
    signSigningMaterial.mockClear();
    await user.click(screen.getByRole("button", { name: "Create job" }));

    expect(
      (screen.getByLabelText("New Job description") as HTMLTextAreaElement).value
    ).toBe("invalid\u0000description");
    await findNotification(
      "Job submission in Project project:alpha: Job description is invalid. Enter at least one Unicode character; null and invalid Unicode characters are not allowed."
    );
    expect(document.activeElement).toBe(screen.getByLabelText("New Job description"));
    expect(signSigningMaterial).not.toHaveBeenCalled();
    expect(runJobCreate).not.toHaveBeenCalled();
  });

  it("presents only the operation identity before the server assigns a Job reference", async () => {
    const user = userEvent.setup();
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} />);

    await enterReadyCredential(user);
    expect(submissionIdentityValue("Operation reference")).not.toBe("Not assigned");
    const disclosure = screen.getByText("Advanced submission identity").closest("details");
    expect(within(disclosure!).queryByText("Job reference", { selector: "dt" })).toBeNull();
  });
  it("cancels preparation before handoff without consuming submission identity", async () => {
    const user = userEvent.setup();
    let finishSigning: (() => void) | undefined;
    const signSigningMaterial = vi.fn<typeof signRfc9421SigningMaterial>(signRfc9421SigningMaterial);
    const runJobCreate = vi.fn();
    render(
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ signSigningMaterial, runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    const operationRef = submissionIdentityValue("Operation reference");
    signSigningMaterial.mockImplementationOnce(
      async (credential, material) =>
        new Promise((resolve) => {
          finishSigning = () => {
            void signRfc9421SigningMaterial(credential, material).then(resolve);
          };
        })
    );

    await user.click(screen.getByRole("button", { name: "Create job" }));
    const create = screen.getByRole("button", { name: "Create job" });
    expect((create as HTMLButtonElement).disabled).toBe(true);
    expect(create.getAttribute("aria-busy")).toBe("true");
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Cancel preparation" })
    );
    expect(runJobCreate).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Cancel preparation" }));

    expect(screen.queryByRole("region", { name: "Notifications" })).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Create job" })
    );
    expect(submissionIdentityValue("Operation reference"))
      .toBe(operationRef);
    finishSigning?.();
    await Promise.resolve();
    expect(runJobCreate).not.toHaveBeenCalled();
  });

  it("rotates operation identity before editing a completed problem attempt", async () => {
    const user = userEvent.setup();
    const createJobSubmissionIdentity = vi.fn()
      .mockReturnValueOnce(testJobCreateIdentity("operation:one"))
      .mockReturnValueOnce(testJobCreateIdentity("operation:two"));
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "rejected",
      httpStatus: 409,
      problem: { status: 409, title: "Operation conflict" },
      problemSource: "problem-json"
    }));
    render(
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ createJobSubmissionIdentity, runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    const firstOperationRef = submissionIdentityValue("Operation reference");
    await user.click(screen.getByRole("button", { name: "Create job" }));
    await waitFor(() => {
      expect(
        visibleNotifications().getByText("Job submission in Project project:alpha: Not accepted (409): Operation conflict")
      ).toBeTruthy();
    });
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Try same submission again" })
    );

    fireEvent.change(screen.getByLabelText("Analysis input"), {
      target: { value: JSON.stringify({ charge: 1 }) }
    });

    expect(firstOperationRef).toBe("operation:one");
    expect(submissionIdentityValue("Operation reference"))
      .toBe("operation:two");
  });

  it("rotates a rejected identity when the signing credential changes", async () => {
    const user = userEvent.setup();
    const createJobSubmissionIdentity = vi.fn()
      .mockReturnValueOnce(testJobCreateIdentity("operation:one"))
      .mockReturnValueOnce(testJobCreateIdentity("operation:two"));
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "rejected",
      httpStatus: 409,
      problem: { status: 409, title: "Operation conflict" },
      problemSource: "problem-json"
    }));
    render(
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ createJobSubmissionIdentity, runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    const firstOperationRef = submissionIdentityValue("Operation reference");
    await user.click(screen.getByRole("button", { name: "Create job" }));
    await screen.findByRole("button", { name: "Try same submission again" });

    await replaceCredential(user);

    expect(firstOperationRef).toBe("operation:one");
    expect(submissionIdentityValue("Operation reference"))
      .toBe("operation:two");
    expect(screen.queryByRole("button", { name: "Try same submission again" }))
      .toBeNull();
  });

  it("offers exact retry for an unconfirmed create without probing a guessed Job reference", async () => {
    const user = userEvent.setup();
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "unconfirmed",
      cause: "network-error",
      message: "The API did not confirm acceptance."
    }));
    const runJobRead = vi.fn();
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobCreate,
      runJobRead
    }} />);

    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    const operationRef = submissionIdentityValue("Operation reference");
    await user.click(screen.getByRole("button", { name: "Create job" }));

    expect(await screen.findByRole("button", {
      name: "Retry same submission"
    })).toBeTruthy();
    expect(screen.getByText(/same operation reference and exact request/)).toBeTruthy();
    expect(submissionIdentityValue("Operation reference")).toBe(operationRef);
    expect(runJobRead).not.toHaveBeenCalled();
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
          projects: [testProject("project:alpha")],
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
        problem: { status: 409, title: "Operation conflict" },
        problemSource: "problem-json"
      })
      .mockResolvedValueOnce({
        status: "committed",
        httpStatus: 200,
        response: validJobCreateResponse({ replayed: true })
      });
    render(
      <Workspace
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

    await user.click(screen.getByRole("button", { name: "Refresh projects" }));
    await waitFor(() => expect(runProjectList).toHaveBeenCalledTimes(2));
    expect((retry as HTMLButtonElement).disabled).toBe(false);
    await user.click(retry);
    await waitFor(() => expect(runJobCreate).toHaveBeenCalledTimes(2));
    expect(runJobCreate.mock.calls[1]?.[0].signedRequest).toMatchObject({
      url: firstRequest?.signedRequest.url,
      body: firstRequest?.signedRequest.body
    });

    settlePendingCall(resolveRefresh, {
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: PROJECT_LIST_RESPONSE_SCHEMA_ID,
        projects: [testProject("project:alpha")],
        nextCursor: null
      }
    }, "Project refresh");
  });

  it("rotates rejected submission identity when refresh removes its project", async () => {
    const user = userEvent.setup();
    const createJobSubmissionIdentity = vi.fn()
      .mockReturnValueOnce(testJobCreateIdentity("operation:one"))
      .mockReturnValueOnce(testJobCreateIdentity("operation:two"));
    let resolveRefresh: ((result: ProjectListResult) => void) | undefined;
    const runProjectList = vi
      .fn<() => Promise<ProjectListResult>>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: {
          schemaId: PROJECT_LIST_RESPONSE_SCHEMA_ID,
          projects: [testProject("project:alpha")],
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
      problem: { status: 409, title: "Operation conflict" },
      problemSource: "problem-json"
    }));
    render(
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{
          createJobSubmissionIdentity,
          runProjectList,
          runJobCreate
        }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    const firstOperationRef = submissionIdentityValue("Operation reference");
    await user.click(screen.getByRole("button", { name: "Create job" }));
    await screen.findByRole("button", { name: "Try same submission again" });
    await user.click(screen.getByRole("button", { name: "Refresh projects" }));

    await waitFor(() => expect(runProjectList).toHaveBeenCalledTimes(2));
    settlePendingCall(resolveRefresh, {
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: PROJECT_LIST_RESPONSE_SCHEMA_ID,
        projects: [testProject("project:next")],
        nextCursor: null
      }
    }, "Project refresh");

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Try same submission again" }))
        .toBeNull();
    });
    expect((screen.getByLabelText("Project") as HTMLSelectElement).value).toBe("");
    expect(firstOperationRef).toBe("operation:one");
    expect(submissionIdentityValue("Operation reference"))
      .toBe("operation:two");
    expect(runJobCreate).toHaveBeenCalledOnce();
  });

  it("keeps a rejected Job retry available while the Add-user draft is open", async () => {
    const user = userEvent.setup();
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "rejected",
      httpStatus: 409,
      problem: { status: 409, title: "Operation conflict" },
      problemSource: "problem-json"
    }));
    render(
      <Workspace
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

    expect(retry.disabled).toBe(false);
    expect(visibleNotifications().getByText("Job submission in Project project:alpha: Not accepted (409): Operation conflict")).toBeTruthy();
  });

  it("shows successful job-create responses without exposing request data", async () => {
    const user = userEvent.setup();
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "committed",
      httpStatus: 201,
      response: validJobCreateResponse()
    }));
    render(
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Create job" }));

    await waitFor(() => {
      expect(screen.getByText(/Submitted \(201\):/)).toBeTruthy();
    });
    expect((screen.getByLabelText("Analysis kind") as HTMLSelectElement).disabled)
      .toBe(false);
    const createJob = screen.getByRole("region", { name: "Create job" });
    expect(within(createJob).queryByText("project_ref")).toBeNull();
    expect(within(createJob).queryByText("analysis_kind_ref")).toBeNull();
    expect(within(createJob).getByText("Specification fingerprint")).toBeTruthy();
    expect(within(createJob).getByLabelText(
      "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
    )).toBeTruthy();
    const snapshot = developerRequestSnapshot("job-create");
    expect(snapshot).toMatchObject({
      owner: "job-create",
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Digest": "[redacted]"
      },
      outcome: { kind: "response", status: 201 }
    });
    const details = JSON.stringify(snapshot);
    expect(details).not.toContain("specification");
    expect(details).not.toContain("charge");
  });

  it("opens a newly created Job only after an authoritative Job read", async () => {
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
    let resolveJobRead!: (result: JobReadResult) => void;
    let jobReadSignal: AbortSignal | undefined;
    const runJobRead = vi.fn(
      (request: SignedJobReadRequest): Promise<JobReadResult> => {
        jobReadSignal = request.signal;
        return new Promise((resolve) => {
          resolveJobRead = resolve;
        });
      }
    );
    render(
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runJobList, runJobCreate, runJobRead }}
      />
    );
    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    await waitFor(() => expect(runJobList).toHaveBeenCalledOnce());
    await user.click(screen.getByRole("button", { name: "Create job" }));

    const openCreatedJob = await screen.findByRole("button", {
      name: "Open created Job"
    });
    expect(jobListSignal?.aborted).toBe(false);
    expect(screen.queryByText("Selected Job:")).toBeNull();

    await user.click(openCreatedJob);
    await waitFor(() => expect(runJobRead).toHaveBeenCalledOnce());
    expect(jobListSignal?.aborted).toBe(false);
    expect(screen.queryByText("Selected Job:")).toBeNull();

    resolveJobRead(validJobReadForCreate());

    const jobList = screen.getByRole("region", { name: "Job list" });
    const selectedJob = screen.getByRole("region", { name: "Selected Job" });
    await waitFor(() => expect(jobListSignal?.aborted).toBe(true));
    expect(jobReadSignal?.aborted).toBe(false);
    expect(within(jobList).queryByText("Loading jobs.")).toBeNull();
    const refreshJobs = within(jobList).getByRole<HTMLButtonElement>("button", {
      name: "Refresh jobs"
    });
    expect(refreshJobs.disabled).toBe(false);
    expect(within(within(selectedJob).getByRole("region", {
      name: "Selected Job details"
    })).getByDisplayValue("Proton reference calculation")).toBeTruthy();
    expect(within(selectedJob).getByRole("button", {
      name: "Cancel Job"
    })).toBeTruthy();

    resolveJobList({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [])
    });
    await user.click(refreshJobs);
    await waitFor(() => expect(runJobList).toHaveBeenCalledTimes(2));
    resolveJobList({
      status: "success", httpStatus: 200,
      response: validJobListResponse("project:alpha", [])
    });
  });

  it("reports a conflicting list identity for the selected created Job", async () => {
    const user = userEvent.setup();
    const listedResult = {
      analysisResultRef: testAnalysisResultRef("b".repeat(64)),
      executionAttemptRef: testExecutionAttemptRef("1".repeat(64)),
      providerRef: testProviderRef("provider:one"),
      resultSchemaId: testResultSchemaId("nmr.result.v1"),
      resultFingerprint: FINGERPRINT,
      resultByteLength: 7,
      createdAt: "2026-07-13T10:00:00Z"
    };
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "committed",
      httpStatus: 201,
      response: validJobCreateResponse()
    }));
    const runJobList = vi
      .fn<() => Promise<JobListResult>>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse("project:alpha", [])
      })
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse("project:alpha", [jobItem("job:one")])
      });
    const runJobAnalysisResultList = vi.fn(
      async (): Promise<JobAnalysisResultListResult> => ({
        status: "success",
        httpStatus: 200,
        response: {
          schemaId: JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID,
          jobRef: TEST_JOB_REFS.one,
          results: [listedResult],
          nextCursor: null
        }
      })
    );
    let resultReadSignal: AbortSignal | undefined;
    const runJobAnalysisResultRead = vi.fn(
      (request: { signal: AbortSignal }) => {
        resultReadSignal = request.signal;
        return new Promise<JobAnalysisResultReadResult>((resolve) => {
          request.signal.addEventListener("abort", () => resolve({
            status: "network-error",
            message: "Superseded result read."
          }), { once: true });
        });
      }
    );
    const runJobRead = vi.fn(async (): Promise<JobReadResult> =>
      validJobReadForCreate()
    );
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobCreate,
      runJobList,
      runJobRead,
      runJobAnalysisResultList,
      runJobAnalysisResultRead
    }} />);
    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Create job" }));
    expect(await screen.findByText(/Submitted \(201\):/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Open created Job" }));
    // Result discovery follows the selected Job's sequential signed reads.
    await user.click(await screen.findByRole("button", { name: /View result/ }, { timeout: 3_000 }));
    await waitFor(() => expect(runJobAnalysisResultRead).toHaveBeenCalledOnce());

    await user.click(screen.getByRole("button", { name: "Refresh jobs" }));

    await waitFor(() => expect(resultReadSignal?.aborted).toBe(true));
    const results = screen.getByRole("region", { name: "Analysis results" });
    expect(within(results).getByText(
      /Results are unavailable because identity details conflict/
    )).toBeTruthy();
    expect(within(results).queryByRole("status")).toBeNull();
    expect(within(results).getByRole("button", {
      name: "Refresh results"
    }).getAttribute("aria-disabled")).toBe("true");
    expect(screen.queryByRole("button", { name: "Cancel Job" })).toBeNull();
    const details = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    expect(details.value).toContain('"cause": "aggregation-conflict"');
  });

  it("opens a created Job without conflicting with an existing list selection", async () => {
    const user = userEvent.setup();
    const existingJob = jobItem("job:existing");
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "committed",
      httpStatus: 201,
      response: validJobCreateResponse()
    }));
    let resolveSupersededRead!: (result: JobReadResult) => void;
    let supersededReadSignal: AbortSignal | undefined;
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [
        existingJob,
        jobItem("job:other")
      ])
    }));
    let jobReadCount = 0;
    const runJobRead = vi.fn((request: SignedJobReadRequest) => {
      jobReadCount += 1;
      if (jobReadCount === 1) {
        supersededReadSignal = request.signal;
        return new Promise<JobReadResult>((resolve) => {
          resolveSupersededRead = resolve;
        });
      }
      return Promise.resolve(validJobReadForCreate());
    });
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobCreate,
      runJobList,
      runJobRead
    }} />);

    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    if (queryJobListRadio("job:existing") === null) {
      await user.click(screen.getByRole("button", { name: "Refresh jobs" }));
    }
    const existingJobInput = await findJobListRadio("job:existing");
    await user.click(existingJobInput);
    await waitFor(() => expect(runJobRead).toHaveBeenCalledOnce());

    await user.click(screen.getByRole("button", { name: "Create job" }));
    await user.click(await screen.findByRole("button", {
      name: "Open created Job"
    }));
    await waitFor(() => expect(runJobRead).toHaveBeenCalledTimes(2));
    expect(supersededReadSignal?.aborted).toBe(true);

    const selectedJob = screen.getByRole("region", { name: "Selected Job" });
    expect(within(selectedJob).getByDisplayValue(
      "Proton reference calculation"
    )).toBeTruthy();
    expect(getJobListRadio("job:existing")).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Job list" })).getByRole("button", {
      name: "Refresh jobs"
    })).toBeTruthy();

    resolveSupersededRead({
      status: "network-error",
      message: "Superseded Job read."
    });
    await waitFor(() => expect(within(screen.getByRole("region", {
      name: "Selected Job"
    })).getByDisplayValue("Proton reference calculation")).toBeTruthy());
    expect(within(screen.getByRole("region", {
      name: "Selected Job"
    })).getByLabelText("job:one")).toBeTruthy();
    expect(screen.getAllByRole("textbox", {
      name: /request and response details/i
    }).every((element) => !(
      element as HTMLTextAreaElement
    ).value.includes('"cause": "aggregation-conflict"'))).toBe(true);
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
    const runJobList = vi
      .fn<() => Promise<JobListResult>>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse("project:alpha", [])
      })
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse("project:alpha", [conflictingOwner])
      });
    const runJobRead = vi.fn(async (): Promise<JobReadResult> =>
      validJobReadForCreate()
    );
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobCreate,
      runJobList,
      runJobRead
    }} />);
    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Create job" }));
    await user.click(await screen.findByRole("button", {
      name: "Open created Job"
    }));
    await waitFor(() => expect(runJobRead).toHaveBeenCalledOnce());

    await user.click(screen.getByRole("button", { name: "Refresh jobs" }));

    await waitFor(() => expect(screen.queryByRole("button", { name: "Cancel Job" })).toBeNull());
    const details = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    expect(details.value).toContain('"cause": "aggregation-conflict"');
  });

  it("reports a replay receipt without inventing a selected snapshot", async () => {
    const user = userEvent.setup();
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [
        jobItem("job:first"),
        jobItem("job:second")
      ])
    }));
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "committed",
      httpStatus: 200,
      response: validJobCreateResponse({ replayed: true })
    }));
    render(<Workspace
      runtimeConfig={RUNTIME_CONFIG}
      workspacePorts={{ runJobCreate, runJobList }}
      view={ReportingPanelView}
    />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Create job" }));

    const createJob = getCreateJobSection();
    await createJob.findByText("Already submitted (200):");
    expect(within(screen.getByTestId("notification-probe")).getByText(
      "Job job:one: Already submitted."
    )).toBeTruthy();
    expect(createJob.getByLabelText("job:one")).toBeTruthy();
    expect((getJobListRadio("job:first") as HTMLInputElement).checked).toBe(
      true
    );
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
          projects: [testProject("project:alpha")],
          nextCursor: null
        }
      })
      .mockImplementationOnce(() => new Promise(() => undefined));
    const runJobCreate = vi.fn();
    render(
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runProjectList, runJobCreate }}
      />
    );
    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Refresh projects" }));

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
          projects: [testProject("project:alpha")],
          nextCursor: testProjectListCursor("page_two")
        }
      })
      .mockImplementationOnce(() => new Promise(() => undefined));
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => ({
      status: "committed",
      httpStatus: 201,
      response: validJobCreateResponse()
    }));
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runProjectList,
      runJobCreate
    }} />);
    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Load more projects" }));
    await waitFor(() => expect(runProjectList).toHaveBeenCalledTimes(2));
    expect(screen.getByRole("button", { name: "Load more projects" })
      .getAttribute("aria-busy")).toBe("true");

    const create = screen.getByRole("button", { name: "Create job" });
    expect(create.getAttribute("aria-disabled")).toBeNull();
    await user.click(create);
    await waitFor(() => expect(runJobCreate).toHaveBeenCalledOnce());
  });

  it("shows provider feedback without retaining echoed job-create input in diagnostics", async () => {
    const user = userEvent.setup();
    const specification =
      "{\n  \"secret\": \"spec-secret\",\n  \"nested\": [\"leaf-secret\"],\n  \"charge\": 0\n}";
    const runJobCreate = vi.fn(async (): Promise<JobCreateResult> => {
      return {
        status: "rejected",
        httpStatus: 400,
        problem: {
          status: 400,
          title: "Bad request",
          detail: "Could not parse token spec-secret.",
          code: "job_create_request_invalid",
          requestId: "request:one"
        },
        problemSource: "problem-json"
      };
    });
    render(
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateForm(user, specification);
    await user.click(screen.getByRole("button", { name: "Create job" }));

    await waitFor(() => {
      expect(
        visibleNotifications().getByText(
          "Job submission in Project project:alpha: Not accepted (400): Bad request: Could not parse token spec-secret."
        )
      ).toBeTruthy();
    });
    const details = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    expect(details.value).toContain('"summary": "Bad request"');
    expect(details.value).toContain('"code": "job_create_request_invalid"');
    expect(details.value).toContain('"requestId": "request:one"');
    for (const leaked of [
      specification,
      "spec-secret",
      "operation:one",
      "project:alpha",
      "nmr"
    ]) {
      expect(details.value).not.toContain(leaked);
    }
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
      <Workspace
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
    expect(submissionIdentityValue("Operation reference")).not.toBe("Not assigned");
    expect(
      (screen.getByLabelText("Analysis kind") as HTMLSelectElement).disabled
    ).toBe(true);
    expect(
      (screen.getByLabelText("Analysis input") as HTMLTextAreaElement).readOnly
    ).toBe(true);
    await user.selectOptions(projectRefInput, "project:next");
    const specification = screen.getByLabelText(
      "Analysis input"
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
    settlePendingCall(resolveJobCreate, {
      status: "committed",
      httpStatus: 201,
      response: validJobCreateResponse()
    }, "Job creation");

    await waitFor(() => {
      expect(screen.getByText(/Submitted \(201\):/)).toBeTruthy();
    });
    expect(document.activeElement).toBe(document.body);
  });

  it("keeps an in-flight Job creation owned above a workspace view failure", async () => {
    const user = userEvent.setup();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    let resolveJobCreate!: (result: JobCreateResult) => void;
    let failJobRendering = true;
    const renderedJob = jobItem("job:render-boundary");
    // Fail only when the selected-Job view reads this display field; detached
    // list projection and list admission can still publish the Job normally.
    Object.defineProperty(renderedJob, "submitterRef", {
      enumerable: true,
      get() {
        if (failJobRendering) throw new Error("Job view failed");
        return "principal:recovered";
      }
    });
    const runJobCreate = vi.fn(
      (): Promise<JobCreateResult> => new Promise((resolve) => {
        resolveJobCreate = resolve;
      })
    );
    const runJobList = vi
      .fn<() => Promise<JobListResult>>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse("project:alpha", [])
      })
      .mockResolvedValue({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse("project:alpha", [renderedJob])
      });

    render(
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runJobCreate, runJobList }}
      />
    );
    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    await waitFor(() => expect(runJobList).toHaveBeenCalledOnce());
    await user.click(screen.getByRole("button", { name: "Create job" }));
    await waitFor(() => expect(runJobCreate).toHaveBeenCalledOnce());

    await user.click(screen.getByRole("button", { name: "Refresh jobs" }));
    expect(await screen.findByText(
      "Workspace controls could not be displayed."
    )).toBeTruthy();
    expect(screen.getByText(
      "Any request already in progress continues, and recovery information is preserved."
    )).toBeTruthy();

    await act(async () => {
      resolveJobCreate({
        status: "committed",
        httpStatus: 201,
        response: validJobCreateResponse()
      });
    });
    failJobRendering = false;
    await user.click(screen.getByRole("button", {
      name: "Try again"
    }));

    expect(await screen.findByText(/Submitted \(201\):/)).toBeTruthy();
    expect(screen.getAllByText("principal:recovered").length).toBeGreaterThan(0);
    expect(runJobCreate).toHaveBeenCalledOnce();
  });

  it("keeps Job creation available while the Add-user draft is open", async () => {
    const user = userEvent.setup();
    const importClientSigningJson = vi.fn(importClientSigningJsonImpl);
    const runJobCreate = vi.fn(
      async (): Promise<JobCreateResult> => new Promise(() => undefined)
    );
    render(
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ importClientSigningJson, runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    importClientSigningJson.mockClear();
    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Replace" }));
    fireEvent.change(screen.getByLabelText("Use a credential"), {
      target: { value: CREDENTIAL_JSON }
    });

    const create = screen.getByRole("button", {
      name: "Create job"
    }) as HTMLButtonElement;
    expect(create.getAttribute("aria-disabled")).toBeNull();
    await user.click(create);
    await waitFor(() => expect(runJobCreate).toHaveBeenCalledOnce());
    expect(importClientSigningJson).not.toHaveBeenCalled();
  });

  it("does not start job creation while credential import is in flight", async () => {
    const user = userEvent.setup();
    const importClientSigningJson = vi.fn(importClientSigningJsonImpl);
    const runJobCreate = vi.fn();
    render(
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ importClientSigningJson, runJobCreate }}
      />
    );

    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Replace" }));
    fireEvent.change(screen.getByLabelText("Use a credential"), {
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

  it("aborts a pending job-create after unmount", async () => {
    const user = userEvent.setup();
    let jobCreateSignal: AbortSignal | undefined;
    const runJobCreate = vi.fn(
      async (request: { signal: AbortSignal }): Promise<JobCreateResult> => {
        jobCreateSignal = request.signal;
        return new Promise(() => undefined);
      }
    );
    const { unmount } = render(
      <Workspace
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

    unmount();
    expect(jobCreateSignal?.aborted).toBe(true);
  });

  it("uses one selected project for create and list", async () => {
    const user = userEvent.setup();
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} />);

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
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} />);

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

  it("loads provider hello records on selection and permits a manual refresh", async () => {
    const user = userEvent.setup();
    const provider = {
      providerRef: providerRef("provider:alpha"),
      displayName: "Alpha operator",
      providerDescription: "Reference calculation service",
      offeringDescription: "NMR prediction",
      lastHelloAt: "2026-07-30T09:00:00Z"
    } as AnalysisProviderListItem;
    let providerReads = 0;
    const runAnalysisProviderList = vi.fn(async (
      request: SignedAnalysisProviderListRequest
    ): Promise<
      AnalysisProviderListResult
    > => {
      const url = new URL(request.signedRequest.url);
      expect(url.searchParams.get("project_ref")).toBe("project:alpha");
      expect(url.searchParams.get("analysis_kind_ref")).toBe("nmr");
      providerReads += 1;
      if (providerReads === 2) {
        return {
          status: "network-error",
          message: "Analysis-provider-list request failed."
        };
      }
      return {
        status: "success",
        httpStatus: 200,
        response: {
          providers: [provider],
          nextCursor: null
        }
      };
    });
    render(
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runAnalysisProviderList }}
      />
    );

    await enterReadyCredential(user);
    await selectProjectScope(user);
    await selectAnalysisKind(user);

    const directory = screen.getByRole("region", {
      name: "Analysis provider directory"
    });
    await waitFor(() => expect(runAnalysisProviderList).toHaveBeenCalledOnce());
    expect(within(directory).getByText(/Alpha operator \(provider:alpha\)/)).toBeTruthy();
    expect(within(directory).getByText("NMR prediction")).toBeTruthy();
    expect(
      within(directory).getByText(/ago$/, {
        selector: `time[datetime="${provider.lastHelloAt}"]`
      }).getAttribute("datetime")
    ).toBe(provider.lastHelloAt);
    const developerUrl = new URL(
      developerRequestSnapshot("analysis-provider-list").url
    );
    expect(developerUrl.searchParams.get("project_ref"))
      .not.toBe("project:alpha");
    expect(developerUrl.searchParams.get("analysis_kind_ref"))
      .not.toBe("nmr");

    await user.click(within(directory).getByRole("button", {
      name: "Refresh providers"
    }));
    await waitFor(() => expect(runAnalysisProviderList).toHaveBeenCalledTimes(2));
    expect((await within(directory).findByRole("alert")).textContent)
      .toContain("Analysis-provider-list request failed.");
    expect(within(directory).getByText("Alpha operator (provider:alpha) -- Reference calculation service"))
      .toBeTruthy();
  });

  it("offers refresh after an accepted empty provider response", async () => {
    const user = userEvent.setup();
    const runAnalysisProviderList = vi.fn(async (): Promise<
      AnalysisProviderListResult
    > => ({
      status: "success",
      httpStatus: 200,
      response: { providers: [], nextCursor: null }
    }));
    render(
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runAnalysisProviderList }}
      />
    );
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await selectAnalysisKind(user);
    const directory = screen.getByRole("region", {
      name: "Analysis provider directory"
    });

    await user.click(within(directory).getByRole("button", {
      name: "Refresh providers"
    }));

    expect(within(directory).getByRole("button", {
      name: "Refresh providers"
    })).toBeTruthy();
  });

  it("loads provider continuation pages from the published cursor", async () => {
    const user = userEvent.setup();
    const cursor = testAnalysisProviderListCursor("bmV4dA");
    const providerItem = (
      ref: "provider:alpha" | "provider:beta",
      displayName: string
    ) => ({
      providerRef: providerRef(ref),
      displayName,
      providerDescription: "Calculation service",
      offeringDescription: "NMR prediction",
      lastHelloAt: "2026-07-30T09:00:00Z"
    }) as AnalysisProviderListItem;
    const runAnalysisProviderList = vi
      .fn<(request: SignedAnalysisProviderListRequest) => Promise<
        AnalysisProviderListResult
      >>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: {
          providers: [providerItem("provider:alpha", "Alpha operator")],
          nextCursor: cursor
        }
      })
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: {
          providers: [providerItem("provider:beta", "Beta operator")],
          nextCursor: null
        }
      });
    render(
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runAnalysisProviderList }}
      />
    );
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await selectAnalysisKind(user);
    const directory = screen.getByRole("region", {
      name: "Analysis provider directory"
    });

    await user.click(await within(directory).findByRole("button", {
      name: "Load more providers"
    }));

    await waitFor(() => expect(runAnalysisProviderList).toHaveBeenCalledTimes(2));
    expect(new URL(
      runAnalysisProviderList.mock.calls[1]![0].signedRequest.url
    ).searchParams.get("cursor")).toBe(cursor);
    expect(new URL(
      developerRequestSnapshot("analysis-provider-list").url
    ).searchParams.get("cursor")).not.toBe(cursor);
    expect(within(directory).getByText(/Alpha operator \(provider:alpha\)/)).toBeTruthy();
    expect(await within(directory).findByText(/Beta operator \(provider:beta\)/)).toBeTruthy();
  });

  it("aborts and ignores provider discovery after Analysis kind changes", async () => {
    const user = userEvent.setup();
    const providerReadResolvers: Array<
      (result: AnalysisProviderListResult) => void
    > = [];
    const requestSignals: AbortSignal[] = [];
    const runAnalysisProviderList = vi.fn((
      request: SignedAnalysisProviderListRequest
    ) => {
      requestSignals.push(request.signal);
      return new Promise<AnalysisProviderListResult>((resolve) => {
        providerReadResolvers.push(resolve);
      });
    });
    render(
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runAnalysisProviderList }}
      />
    );
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await selectAnalysisKind(user);
    const directory = screen.getByRole("region", {
      name: "Analysis provider directory"
    });
    await waitFor(() => expect(runAnalysisProviderList).toHaveBeenCalledOnce());

    await selectAnalysisKind(user, "nmr_short");

    await waitFor(() => expect(runAnalysisProviderList).toHaveBeenCalledTimes(2));
    expect(requestSignals[0]?.aborted).toBe(true);
    expect(within(directory).getByRole("button", {
      name: "Refresh providers"
    }).getAttribute("aria-busy")).toBe("true");
    await act(async () => providerReadResolvers[0]?.({
      status: "success",
      httpStatus: 200,
      response: {
        providers: [{
          providerRef: providerRef("provider:late"),
          displayName: "Late operator",
          providerDescription: "Late service",
          offeringDescription: "Late offering",
          lastHelloAt: "2026-07-30T09:00:00Z"
        } as AnalysisProviderListItem],
        nextCursor: null
      }
    }));
    expect(within(directory).queryByText("Late operator")).toBeNull();
    await act(async () => providerReadResolvers[1]?.({
      status: "success",
      httpStatus: 200,
      response: { providers: [], nextCursor: null }
    }));
  });

  it("loads and refreshes the selected Job provider set without changing Analysis", async () => {
    const user = userEvent.setup();
    let staleCompoundEdit: (() => void) | undefined;
    const ProviderEditAuditView = forwardRef<
      CredentialImportViewHandle,
      WorkspaceViewProps
    >((props, ref) => {
      const binding = jobProviderSelectionPanelProps({
        ...props,
        beginEdit: props.commands.providerSelection.beginEditForJobAnalysis,
        beginEditAllowed: true
      });
      if (
        staleCompoundEdit === undefined &&
        binding.model.kind === "visible" &&
        binding.model.editor.kind === "edit" &&
        !binding.model.editor.disabled
      ) staleCompoundEdit = binding.actions.onBeginEdit;
      return <PanelWorkspaceView ref={ref} {...props} />;
    });
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [jobItem("job:first")])
    }));
    const analysisKinds = [
      { analysisKindRef: testAnalysisKindRef("nmr"), name: "NMR" },
      {
        analysisKindRef: testAnalysisKindRef("nmr_short"),
        name: "NMR short"
      }
    ];
    const runAnalysisKindList = vi
      .fn<() => Promise<AnalysisKindListResult>>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: {
          schemaId: ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID,
          projectRef: testProjectRef("project:alpha"),
          analysisKinds,
          nextCursor: testAnalysisKindListCursor("a2luZA")
        }
      })
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: {
          schemaId: ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID,
          projectRef: testProjectRef("project:alpha"),
          analysisKinds: [],
          nextCursor: null
        }
      });
    const runJobProviderSelectionRead = vi
      .fn<(request: SignedJobProviderSelectionReadRequest) => Promise<
        JobProviderSelectionReadResult
      >>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: { providerRefs: [providerRef("provider:alpha")] }
      })
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: { providerRefs: [providerRef("provider:alpha")] }
      })
      .mockResolvedValueOnce({
        status: "network-error",
        message: "Job-provider-selection read request failed."
      });
    const runAnalysisProviderList = vi.fn(async (): Promise<
      AnalysisProviderListResult
    > => ({
      status: "success",
      httpStatus: 200,
      response: { providers: [], nextCursor: null }
    }));
    render(<Workspace
      runtimeConfig={RUNTIME_CONFIG}
      view={ProviderEditAuditView}
      workspacePorts={{
        runJobList,
        runAnalysisKindList,
        runAnalysisProviderList,
        runJobProviderSelectionRead
      }}
    />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await selectAnalysisKind(user, "nmr_short");
    await user.click(await findJobListRadio("job:first"));
    const panel = screen.getByRole("region", { name: "Selected Analysis providers" });

    await waitFor(() => expect(runJobProviderSelectionRead).toHaveBeenCalledOnce());
    expect(runJobProviderSelectionRead).toHaveBeenCalledWith(
      expect.objectContaining({
        signedRequest: expect.objectContaining({
          method: "GET",
          url: "https://api.example.test/v1/jobs/job:first/providers"
        })
      })
    );
    expect(within(panel).getByText("provider:alpha")).toBeTruthy();
    expect(developerRequestSnapshot("job-provider-selection-read").url)
      .not.toContain("job:first");

    const providerDirectoryReads = runAnalysisProviderList.mock.calls.length;
    await user.click(within(panel).getByRole("button", {
      name: "Edit provider selection"
    }));
    await user.click(screen.getByRole("button", {
      name: "Load more analysis kinds"
    }));
    await waitFor(() => expect(runAnalysisKindList).toHaveBeenCalledTimes(2));
    expect((screen.getByLabelText("Analysis kind") as HTMLSelectElement).value)
      .toBe("nmr_short");
    expect(runAnalysisProviderList).toHaveBeenCalledOnce();
    expect(runAnalysisProviderList).toHaveBeenCalledTimes(providerDirectoryReads);
    await user.click(within(panel).getByRole("button", {
      name: "Cancel editing"
    }));

    await user.click(within(panel).getByRole("button", {
      name: "Refresh provider selection"
    }));
    await waitFor(() => expect(runJobProviderSelectionRead).toHaveBeenCalledTimes(2));
    expect(within(panel).getByRole("button", {
      name: "Edit provider selection"
    })).toBeTruthy();
    if (staleCompoundEdit === undefined) {
      throw new Error("Expected a captured provider Edit command.");
    }
    act(staleCompoundEdit);
    expect((screen.getByLabelText("Analysis kind") as HTMLSelectElement).value)
      .toBe("nmr_short");
    expect(runAnalysisProviderList).toHaveBeenCalledTimes(providerDirectoryReads);
    expect(within(panel).getByRole("button", {
      name: "Edit provider selection"
    })).toBeTruthy();
    expect(within(panel).queryByRole("button", {
      name: "Cancel editing"
    })).toBeNull();

    await new Promise(resolve => setTimeout(resolve, 510));
    await user.click(within(panel).getByRole("button", {
      name: "Refresh provider selection"
    }));
    expect((await within(panel).findByRole("alert")).textContent)
      .toContain("Job-provider-selection read request failed.");
    expect(within(panel).getByText("provider:alpha")).toBeTruthy();
  });

  it("aborts a provider-selection read when another Job is selected", async () => {
    const user = userEvent.setup();
    const providerReads: Array<Readonly<{
      request: SignedJobProviderSelectionReadRequest;
      resolve: (result: JobProviderSelectionReadResult) => void;
    }>> = [];
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [
        jobItem("job:first"),
        jobItem("job:second")
      ])
    }));
    const runJobProviderSelectionRead = vi.fn(
      (request: SignedJobProviderSelectionReadRequest) => {
        return new Promise<JobProviderSelectionReadResult>((resolve) => {
          providerReads.push({ request, resolve });
        });
      }
    );
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobProviderSelectionRead
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    const panel = screen.getByRole("region", { name: "Selected Analysis providers" });
    await waitFor(() => expect(runJobProviderSelectionRead).toHaveBeenCalledOnce());

    await user.click(getJobListRadio("job:second"));

    expect(providerReads[0]?.request.signal.aborted).toBe(true);
    await act(async () => providerReads[0]?.resolve({
      status: "success",
      httpStatus: 200,
      response: { providerRefs: [providerRef("provider:late")] }
    }));
    await waitFor(() => expect(runJobProviderSelectionRead).toHaveBeenCalledTimes(2));
    expect(providerReads[1]?.request.signedRequest.url).toBe(
      "https://api.example.test/v1/jobs/job:second/providers"
    );
    await act(async () => providerReads[1]?.resolve({
      status: "success",
      httpStatus: 200,
      response: { providerRefs: [providerRef("provider:current")] }
    }));
    expect(await within(panel).findByText("provider:current")).toBeTruthy();
    expect(within(panel).queryByText("provider:late")).toBeNull();
  });

  it("selects the Job Analysis before editing its providers", async () => {
    const user = userEvent.setup();
    let staleCompoundEdit: (() => void) | undefined;
    let staleAnalysisRefresh: (() => void) | undefined;
    let staleAnalysisSelection: (() => void) | undefined;
    const JobAnalysisProviderEditView = forwardRef<
      CredentialImportViewHandle,
      WorkspaceViewProps
    >((props, ref) => {
      const commands = {
        ...props.commands,
        providerSelection: {
          ...props.commands.providerSelection,
          beginEdit:
            props.commands.providerSelection.beginEditForJobAnalysis
        }
      };
      const binding = jobProviderSelectionPanelProps({
        ...props,
        commands,
        beginEdit: commands.providerSelection.beginEdit,
        beginEditAllowed: true
      });
      if (
        staleCompoundEdit === undefined &&
        binding.model.kind === "visible" &&
        binding.model.editor.kind === "edit" &&
        !binding.model.editor.disabled
      ) {
        staleCompoundEdit = binding.actions.onBeginEdit;
        staleAnalysisRefresh =
          commands.projectScope.refreshAnalysisKindsPreservingProviderEdit;
        staleAnalysisSelection = () =>
          commands.projectScope.selectAnalysisKindPreservingProviderEdit(
            testAnalysisKindRef("nmr_short")
          );
      }
      return <PanelWorkspaceView {...props} ref={ref} commands={commands} />;
    });
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [jobItem("job:first")])
    }));
    const runAnalysisProviderList = vi.fn(async (
      _request: SignedAnalysisProviderListRequest
    ): Promise<AnalysisProviderListResult> => ({
      status: "success",
      httpStatus: 200,
      response: {
        providers: [{
          providerRef: providerRef("provider:beta"),
          displayName: "Beta operator",
          providerDescription: "Calculation service",
          offeringDescription: "NMR prediction",
          lastHelloAt: "2026-07-30T09:00:00Z"
        }],
        nextCursor: null
      }
    }));
    let settleAnalysisRefresh: ((result: AnalysisKindListResult) => void) |
      undefined;
    const analysisKindsResponse: AnalysisKindListResult = {
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID,
        projectRef: testProjectRef("project:alpha"),
        analysisKinds: [
          { analysisKindRef: testAnalysisKindRef("nmr"), name: "NMR" },
          {
            analysisKindRef: testAnalysisKindRef("nmr_short"),
            name: "NMR short"
          }
        ],
        nextCursor: testAnalysisKindListCursor("a2luZA")
      }
    };
    const runAnalysisKindList = vi
      .fn<() => Promise<AnalysisKindListResult>>()
      .mockResolvedValueOnce(analysisKindsResponse)
      .mockImplementationOnce(() => new Promise((resolve) => {
        settleAnalysisRefresh = resolve;
      }));
    const runJobProviderSelectionRead = vi.fn(async (): Promise<
      JobProviderSelectionReadResult
    > => ({
      status: "success",
      httpStatus: 200,
      response: { providerRefs: [providerRef("provider:alpha")] }
    }));
    let handoffWasGuarded = false;
    const runJobProviderSelectionUpdate = vi.fn(async (
      _request: SignedJobProviderSelectionUpdateRequest
    ): Promise<JobProviderSelectionUpdateResult> => {
      const unload = new Event("beforeunload", { cancelable: true });
      handoffWasGuarded = !window.dispatchEvent(unload) && unload.defaultPrevented;
      return {
        status: "committed",
        httpStatus: 200,
        response: { providerRefs: [providerRef("provider:beta")] }
      };
    });
    render(<Workspace
      runtimeConfig={RUNTIME_CONFIG}
      view={JobAnalysisProviderEditView}
      workspacePorts={{
        runJobList,
        runAnalysisKindList,
        runAnalysisProviderList,
        runJobProviderSelectionRead,
        runJobProviderSelectionUpdate
      }}
    />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await selectAnalysisKind(user, "nmr_short");
    await waitFor(() => expect(runAnalysisProviderList).toHaveBeenCalledOnce());
    expect(runAnalysisProviderList.mock.calls[0]?.[0].signedRequest.url)
      .toContain("analysis_kind_ref=nmr_short");
    await user.click(await findJobListRadio("job:first"));
    const panel = screen.getByRole("region", {
      name: "Selected Analysis providers"
    });
    await within(panel).findByText("provider:alpha");

    if (
      staleCompoundEdit === undefined || staleAnalysisRefresh === undefined ||
      staleAnalysisSelection === undefined
    ) throw new Error("Expected captured v1b Analysis/provider commands.");
    await user.click(screen.getByRole("button", {
      name: "Load more analysis kinds"
    }));
    await waitFor(() => expect(runAnalysisKindList).toHaveBeenCalledTimes(2));
    act(staleCompoundEdit);
    expect(within(panel).queryByRole("button", {
      name: "Cancel editing"
    })).toBeNull();
    expect((screen.getByLabelText("Analysis kind") as HTMLSelectElement).value)
      .toBe("nmr_short");
    await act(async () => settleAnalysisRefresh?.({
      ...analysisKindsResponse,
      response: {
        ...analysisKindsResponse.response,
        nextCursor: null
      }
    }));

    await user.click(within(panel).getByRole("button", {
      name: "Edit provider selection"
    }));
    await waitFor(() => expect(runAnalysisProviderList).toHaveBeenCalledTimes(2));
    expect((screen.getByLabelText("Analysis kind") as HTMLSelectElement).value)
      .toBe("nmr");
    expect(runAnalysisProviderList.mock.calls[1]?.[0].signedRequest.url)
      .toContain("analysis_kind_ref=nmr");
    act(staleAnalysisRefresh);
    act(staleAnalysisSelection);
    expect(runAnalysisKindList).toHaveBeenCalledTimes(2);
    expect((screen.getByLabelText("Analysis kind") as HTMLSelectElement).value)
      .toBe("nmr");
    await user.click(within(panel).getByLabelText(/provider:alpha/));
    await user.click(within(panel).getByLabelText(/Beta operator/));
    expect(runJobProviderSelectionUpdate).not.toHaveBeenCalled();
    await user.click(within(panel).getByRole("button", {
      name: "Review changes"
    }));
    expect(runJobProviderSelectionUpdate).not.toHaveBeenCalled();
    await user.click(within(panel).getByRole("button", {
      name: "Confirm changes"
    }));

    await waitFor(() => expect(runJobProviderSelectionUpdate).toHaveBeenCalledOnce());
    expect(handoffWasGuarded).toBe(true);
    expect(runJobProviderSelectionUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        signedRequest: expect.objectContaining({
          method: "PUT",
          url: "https://api.example.test/v1/jobs/job:first/providers",
          body: '{"provider_refs":["provider:beta"]}'
        })
      })
    );
    expect(within(panel).getByText(/provider:beta/)).toBeTruthy();
    const updateSnapshot = developerRequestSnapshot(
      "job-provider-selection-update"
    );
    expect(updateSnapshot.url).not.toContain("job:first");
    expect(JSON.stringify(updateSnapshot)).not.toContain("provider:beta");
  });

  it.each(["provider", "upload"] as const)(
    "preserves a %s edit against commands captured before editing",
    async (editor) => {
      const user = userEvent.setup();
      let currentView: WorkspaceViewProps | undefined;
      const CaptureView = forwardRef<CredentialImportViewHandle, WorkspaceViewProps>(
        function CaptureView(props, ref) {
          currentView = props;
          return <PanelWorkspaceView {...props} ref={ref} />;
        }
      );
      function view(): WorkspaceViewProps {
        if (currentView === undefined) throw new Error("Workspace missing.");
        return currentView;
      }
      const specification = testJobSpecification("Selection edit fixture");
      const first = await jobItemWithSpecification("job:first", specification);
      const second = await jobItemWithSpecification("job:second", specification);
      const runJobStateUpdate = vi.fn(
        (): Promise<JobStateUpdateResult> => new Promise(() => {})
      );
      render(<Workspace runtimeConfig={RUNTIME_CONFIG} view={CaptureView} workspacePorts={{
        runJobList: async () => ({ status: "success", httpStatus: 200,
          response: validJobListResponse("project:alpha", [first, second]) }),
        runJobRead: async (request) => ({ status: "success", httpStatus: 200,
          response: { schemaId: JOB_READ_RESPONSE_SCHEMA_ID,
            job: request.signedRequest.url.includes("job:second") ? second : first,
            specification } }),
        runJobStateUpdate,
        runAnalysisProviderList: async () => ({ status: "success", httpStatus: 200,
          response: { providers: [], nextCursor: null } }),
        runJobProviderSelectionRead: async () => ({ status: "success", httpStatus: 200,
          response: { providerRefs: [providerRef("provider:alpha")] } }),
        runJobUploadSetRead: async () => ({ status: "success", httpStatus: 200, response: [] })
      }} />);
      await enterReadyCredential(user);
      await selectProjectScope(user);
      await selectAnalysisKind(user);
      await user.click(await findJobListRadio("job:first"));
      await waitFor(() => {
        expect(view().snapshot.jobScoped.selectedJob?.specification).toBe(specification);
        expect(view().snapshot.jobScoped.providerSelection.workflow.status).toBe("ready");
        expect(view().snapshot.jobScoped.uploadSet.view.status).toBe("ready");
      });
      const before = view();
      const selected = before.snapshot.jobScoped.selectedJob;
      const createCandidate = before.snapshot.jobCreate.workflow;
      if (selected === undefined || createCandidate.tag !== "editing") {
        throw new Error("Expected selected Job and editable creation candidate.");
      }
      act(() => {
        if (editor === "provider") {
          const candidate = before.snapshot.jobScoped.providerSelection.workflow;
          if (candidate.status !== "ready") throw new Error("Providers missing.");
          expect(before.commands.providerSelection.beginEdit(candidate)).toBe(true);
        } else {
          const candidate = before.snapshot.jobScoped.uploadSet.view;
          if (candidate.status !== "ready") throw new Error("Uploads missing.");
          expect(before.commands.jobUploadSet.beginEdit(candidate, selected)).toBe(true);
        }
      });
      const editing = view().snapshot;
      expect(editing.jobList.selectionDisabled).toBe(true);
      expect(editing.projectScope.projectSelectionLocked).toBe(true);
      expect(editing.identity.credentialChangeLocked).toBe(true);
      expect(screen.getByRole<HTMLButtonElement>("button", { name: "Close Job" }).disabled).toBe(true);
      const capturedCommands = [
        () => before.commands.jobList.select(second.jobRef),
        () => before.commands.projectScope.selectProject(projectRef("project:next")),
        () => before.commands.jobCreate.startFromSelected(createCandidate, selected),
        () => before.commands.identity.beginReplacement(),
        () => before.commands.stateUpdate.update(selected),
        () => {
          const target = before.snapshot.jobScoped.cancellation.target;
          if (target === undefined) throw new Error("Cancellation target missing.");
          expect(before.commands.cancellation.begin(target)).toBe(false);
        },
        () => {
          const candidate = before.snapshot.jobScoped.providerSelection.workflow;
          if (candidate.status === "ready") before.commands.providerSelection.beginEditForJobAnalysis(candidate);
        },
        () => {
          const candidate = before.snapshot.jobScoped.uploadSet.view;
          if (candidate.status === "ready") before.commands.jobUploadSet.beginEdit(candidate, selected);
        }
      ];
      for (const command of capturedCommands) {
        await act(async () => { command(); });
        const after = view().snapshot;
        expect(after.jobScoped.selectedJob).toBe(selected);
        expect(after.projectScope.currentScope).toEqual(editing.projectScope.currentScope);
        expect(after.identity.importWorkflow).toBe(editing.identity.importWorkflow);
        expect(after.jobCreate.workflow).toBe(editing.jobCreate.workflow);
        expect(after.jobScoped.providerSelection.workflow).toBe(editing.jobScoped.providerSelection.workflow);
        expect(after.jobScoped.uploadSet.view).toBe(editing.jobScoped.uploadSet.view);
        expect(after.jobScoped.stateUpdate).toBe(editing.jobScoped.stateUpdate);
        expect(runJobStateUpdate).not.toHaveBeenCalled();
      }
      act(() => {
        if (editor === "provider") {
          const candidate = view().snapshot.jobScoped.providerSelection.workflow;
          if (candidate.status !== "draft") throw new Error("Provider edit lost.");
          view().commands.providerSelection.discardEdit(candidate);
        } else {
          const candidate = view().snapshot.jobScoped.uploadSet.view;
          if (candidate.status !== "editing") throw new Error("Upload edit lost.");
          view().commands.jobUploadSet.cancelEdit(candidate);
        }
      });
      act(() => {
        view().commands.stateUpdate.update(selected);
        const providerCandidate = view().snapshot.jobScoped.providerSelection.workflow;
        const uploadCandidate = view().snapshot.jobScoped.uploadSet.view;
        if (providerCandidate.status !== "ready" || uploadCandidate.status !== "ready") {
          throw new Error("Expected restored selections.");
        }
        expect(view().commands.providerSelection.beginEdit(providerCandidate)).toBe(false);
        expect(view().commands.jobUploadSet.beginEdit(uploadCandidate, selected)).toBe(false);
      });
      const preparing = view().snapshot.jobScoped.stateUpdate;
      if (preparing.status !== "preparing") throw new Error("State update did not start preparing.");
      act(() => view().commands.stateUpdate.cancelPreparation(preparing));
      await user.click(getJobListRadio("job:second"));
      await waitFor(() => expect(view().snapshot.jobScoped.selectedJob?.snapshot.jobRef).toBe(second.jobRef));
    }
  );

  it("retains an uncertain clearing outcome while another Job remains readable", async () => {
    const user = userEvent.setup();
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [
        jobItem("job:first"),
        jobItem("job:second")
      ])
    }));
    const runJobProviderSelectionRead = vi
      .fn<() => Promise<JobProviderSelectionReadResult>>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: { providerRefs: [providerRef("provider:alpha")] }
      })
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: { providerRefs: [providerRef("provider:beta")] }
      })
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: { providerRefs: [] }
      });
    const runJobProviderSelectionUpdate = vi.fn(async (): Promise<
      JobProviderSelectionUpdateResult
    > => ({
      status: "unconfirmed",
      cause: "network-error",
      message:
        "The API may have received the update, but the connection failed before a response was received. The provider selection may already have changed. Load the current provider selection before making another change."
    }));
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobProviderSelectionRead,
      runJobProviderSelectionUpdate
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    const panel = screen.getByRole("region", { name: "Selected Analysis providers" });
    await waitForCurrentProviderSelection(panel, "provider:alpha");
    await user.click(within(panel).getByRole("button", {
      name: "Edit provider selection"
    }));
    await user.click(within(panel).getByRole("button", { name: "Clear all" }));
    await user.click(within(panel).getByRole("button", {
      name: "Review changes"
    }));
    await user.click(within(panel).getByRole("button", {
      name: "Confirm no providers"
    }));
    await within(panel).findByText("Update unconfirmed");
    expect(runJobProviderSelectionUpdate).toHaveBeenCalledOnce();
    expect(runJobProviderSelectionUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        signedRequest: expect.objectContaining({
          method: "PUT",
          url: "https://api.example.test/v1/jobs/job:first/providers",
          body: '{"provider_refs":[]}'
        })
      })
    );

    await user.click(getJobListRadio("job:second"));

    expect(within(panel).getByText("Previous update unconfirmed")).toBeTruthy();
    const recovery = within(panel).getByRole("region", {
      name: "Unconfirmed provider selection"
    });
    expect(within(recovery).getByLabelText("job:first")).toBeTruthy();
    expect(await within(panel).findByText("provider:beta")).toBeTruthy();
    expect(runJobProviderSelectionUpdate).toHaveBeenCalledOnce();
    expect((within(panel).getByRole("button", {
      name: "Edit provider selection"
    }) as HTMLButtonElement).disabled).toBe(true);

    await user.click(getJobListRadio("job:first"));
    expect(await within(panel).findByText(
      "Current selection matches the requested update."
    )).toBeTruthy();
    expect(within(panel).queryByText("Previous update unconfirmed")).toBeNull();
    expect(runJobProviderSelectionUpdate).toHaveBeenCalledOnce();
  });

  it("discards provider replacement preparation when the API origin changes", async () => {
    const user = userEvent.setup();
    const signSigningMaterial = vi.fn<typeof signRfc9421SigningMaterial>(
      signRfc9421SigningMaterial
    );
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [jobItem("job:first")])
    }));
    const runJobProviderSelectionRead = vi.fn(async (): Promise<
      JobProviderSelectionReadResult
    > => ({
      status: "success",
      httpStatus: 200,
      response: { providerRefs: [providerRef("provider:alpha")] }
    }));
    const runJobProviderSelectionUpdate = vi.fn();
    const ports = {
      signSigningMaterial,
      runJobList,
      runJobProviderSelectionRead,
      runJobProviderSelectionUpdate
    };
    const { rerender } = render(
      <Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={ports} />
    );
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    const panel = screen.getByRole("region", { name: "Selected Analysis providers" });
    await user.click(within(panel).getByRole("button", {
      name: "Refresh provider selection"
    }));
    await waitForCurrentProviderSelection(panel, "provider:alpha");
    await user.click(within(panel).getByRole("button", {
      name: "Edit provider selection"
    }));
    await user.click(within(panel).getByRole("button", { name: "Clear all" }));
    await user.click(within(panel).getByRole("button", {
      name: "Review changes"
    }));
    signSigningMaterial.mockImplementationOnce(() => new Promise<never>(() => {}));
    await user.click(within(panel).getByRole("button", {
      name: "Confirm no providers"
    }));
    await within(panel).findByText("Preparing provider selection update.");

    rerender(<Workspace
      runtimeConfig={{ nmrApiOrigin: "https://next-api.example.test" }}
      workspacePorts={ports}
    />);

    expect(runJobProviderSelectionUpdate).not.toHaveBeenCalled();
    expect(within(panel).queryByText("Previous update unconfirmed")).toBeNull();
    expect(within(panel).queryByText("Update unconfirmed")).toBeNull();
  });

  it("retains provider replacement uncertainty when the API origin changes after handoff", async () => {
    const user = userEvent.setup();
    let requestSignal: AbortSignal | undefined;
    let settleUpdate!: (result: JobProviderSelectionUpdateResult) => void;
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [jobItem("job:first")])
    }));
    const runJobProviderSelectionRead = vi.fn(async (): Promise<
      JobProviderSelectionReadResult
    > => ({
      status: "success",
      httpStatus: 200,
      response: { providerRefs: [providerRef("provider:alpha")] }
    }));
    const runJobProviderSelectionUpdate = vi.fn(
      (request: SignedJobProviderSelectionUpdateRequest) => {
        requestSignal = request.signal;
        return new Promise<JobProviderSelectionUpdateResult>((resolve) => {
          settleUpdate = resolve;
        });
      }
    );
    const ports = {
      runJobList,
      runJobProviderSelectionRead,
      runJobProviderSelectionUpdate
    };
    const { rerender } = render(
      <Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={ports} />
    );
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    const panel = screen.getByRole("region", { name: "Selected Analysis providers" });
    await user.click(within(panel).getByRole("button", {
      name: "Refresh provider selection"
    }));
    await waitForCurrentProviderSelection(panel, "provider:alpha");
    await user.click(within(panel).getByRole("button", {
      name: "Edit provider selection"
    }));
    await user.click(within(panel).getByRole("button", { name: "Clear all" }));
    await user.click(within(panel).getByRole("button", {
      name: "Review changes"
    }));
    await user.click(within(panel).getByRole("button", {
      name: "Confirm no providers"
    }));
    await waitFor(() => expect(runJobProviderSelectionUpdate).toHaveBeenCalledOnce());

    rerender(<Workspace
      runtimeConfig={{ nmrApiOrigin: "https://next-api.example.test" }}
      workspacePorts={ports}
    />);

    expect(requestSignal?.aborted).toBe(true);
    expect(await within(panel).findByText("Previous update unconfirmed")).toBeTruthy();
    expect(within(panel).getByText(
      /before the API origin changed/
    )).toBeTruthy();
    await act(async () => settleUpdate({
      status: "committed",
      httpStatus: 200,
      response: { providerRefs: [] }
    }));
    expect(within(panel).getByText("Previous update unconfirmed")).toBeTruthy();
    expect(within(panel).queryByText("Provider selection updated.")).toBeNull();
  });

  it("reports a provider-selection port throw as unconfirmed without retrying", async () => {
    const user = userEvent.setup();
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [jobItem("job:first")])
    }));
    const runJobProviderSelectionRead = vi.fn(async (): Promise<
      JobProviderSelectionReadResult
    > => ({
      status: "success",
      httpStatus: 200,
      response: { providerRefs: [providerRef("provider:alpha")] }
    }));
    const runJobProviderSelectionUpdate = vi.fn(async () => {
      throw new Error("workspace port failed");
    });
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobProviderSelectionRead,
      runJobProviderSelectionUpdate
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    const panel = screen.getByRole("region", { name: "Selected Analysis providers" });
    await user.click(within(panel).getByRole("button", {
      name: "Refresh provider selection"
    }));
    await waitForCurrentProviderSelection(panel, "provider:alpha");
    await user.click(within(panel).getByRole("button", {
      name: "Edit provider selection"
    }));
    await user.click(within(panel).getByRole("button", { name: "Clear all" }));
    await user.click(within(panel).getByRole("button", {
      name: "Review changes"
    }));
    await user.click(within(panel).getByRole("button", {
      name: "Confirm no providers"
    }));

    expect(await within(panel).findByText("Update unconfirmed")).toBeTruthy();
    expect(runJobProviderSelectionUpdate).toHaveBeenCalledOnce();
    expect(developerRequestSnapshot("job-provider-selection-update").outcome)
      .toMatchObject({ kind: "client", cause: "port-failure" });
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
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ runAnalysisKindList }} />);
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

  it("loads Project-scoped discovery when a Project is selected manually", async () => {
    const user = userEvent.setup();
    const runProjectList = vi.fn(async (): Promise<ProjectListResult> => ({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: PROJECT_LIST_RESPONSE_SCHEMA_ID,
        projects: [
          testProject("project:alpha"),
          testProject("project:next")
        ],
        nextCursor: null
      }
    }));
    const runAnalysisKindList = vi.fn(
      async (): Promise<AnalysisKindListResult> => ({
        status: "success",
        httpStatus: 200,
        response: {
          schemaId: ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID,
          projectRef: testProjectRef("project:next"),
          analysisKinds: [],
          nextCursor: null
        }
      })
    );
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:next", [])
    }));
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runProjectList,
      runAnalysisKindList,
      runJobList
    }} />);
    await enterReadyCredential(user);

    await user.click(screen.getByRole("button", { name: "Refresh projects" }));
    await screen.findByRole("option", { name: "project:alpha" });
    expect(runAnalysisKindList).not.toHaveBeenCalled();
    expect(runJobList).not.toHaveBeenCalled();

    await user.selectOptions(projectScopeSelect(), "project:next");

    await waitFor(() => {
      expect(runAnalysisKindList).toHaveBeenCalledOnce();
      expect(runJobList).toHaveBeenCalledOnce();
    });
    expect(screen.getByText("No jobs.")).toBeTruthy();
  });

  it("does not cancel a newly selected Project while clearing the previous one", async () => {
    const user = userEvent.setup();
    let current: WorkspaceViewProps | undefined;
    const CaptureView = forwardRef<CredentialImportViewHandle, WorkspaceViewProps>(function CaptureView(props, ref) {
      current = props;
      return <PanelWorkspaceView {...props} ref={ref} />;
    });
    const pending: Array<{ project: string | null; signal: AbortSignal; finish: (result: JobListResult) => void }> = [];
    const runJobList = vi.fn((request: Parameters<typeof import("../../../src/api/job-list").runJobList>[0]) =>
      new Promise<JobListResult>(finish => {
        const project = new URL(request.signedRequest.url).searchParams.get("project_ref");
        pending.push({ project, signal: request.signal, finish });
        if (project === "project:alpha") request.signal.addEventListener("abort", () =>
          current?.commands.projectScope.selectProject(testProjectRef("project:next")), { once: true });
      }));
    const runProjectList = vi.fn(async (): Promise<ProjectListResult> => ({ status: "success", httpStatus: 200,
      response: { schemaId: PROJECT_LIST_RESPONSE_SCHEMA_ID,
        projects: [testProject("project:alpha"), testProject("project:next")], nextCursor: null } }));
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} view={CaptureView} workspacePorts={{ runProjectList, runJobList }} />);
    try {
      await enterReadyCredential(user);
      act(() => current?.commands.projectScope.refreshProjects());
      await waitFor(() => expect(current?.snapshot.projectScope.projectDiscovery.status).toBe("success"));
      act(() => current?.commands.projectScope.selectProject(testProjectRef("project:alpha")));
      await waitFor(() => expect(pending.some(request => request.project === "project:alpha")).toBe(true));
      act(() => current?.commands.projectScope.selectProject(null));
      await waitFor(() => expect(pending.some(request => request.project === "project:next")).toBe(true));
      const next = pending.find(request => request.project === "project:next");
      expect(next?.signal.aborted).toBe(false);
      next?.finish({ status: "success", httpStatus: 200, response: validJobListResponse("project:next", []) });
      await waitFor(() => expect(current?.snapshot.jobList.state).toMatchObject({ status: "success", projectRef: "project:next" }));
    } finally {
      for (const request of pending) request.finish({ status: "success", httpStatus: 200,
        response: validJobListResponse(request.project ?? "project:alpha", []) });
    }
  });

  it("keeps the newest Analysis-kind provider read during reentrant selection", async () => {
    const user = userEvent.setup();
    let current: WorkspaceViewProps | undefined;
    const CaptureView = forwardRef<CredentialImportViewHandle, WorkspaceViewProps>(function CaptureView(props, ref) {
      current = props;
      return <PanelWorkspaceView {...props} ref={ref} />;
    });
    const pending: Array<{ kind: string | null; signal: AbortSignal; finish: (result: AnalysisProviderListResult) => void }> = [];
    const runAnalysisProviderList = vi.fn((request: Parameters<typeof import("../../../src/api/analysis-provider-list").runAnalysisProviderList>[0]) =>
      new Promise<AnalysisProviderListResult>(finish => {
        const kind = new URL(request.signedRequest.url).searchParams.get("analysis_kind_ref");
        pending.push({ kind, signal: request.signal, finish });
        if (kind === "first") request.signal.addEventListener("abort", () =>
          current?.commands.projectScope.selectAnalysisKind(testAnalysisKindRef("newest")), { once: true });
      }));
    const runAnalysisKindList = vi.fn(async (): Promise<AnalysisKindListResult> => ({ status: "success", httpStatus: 200,
      response: { schemaId: ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID, projectRef: testProjectRef("project:alpha"),
        analysisKinds: ["first", "middle", "newest"].map(ref => ({ analysisKindRef: testAnalysisKindRef(ref), name: ref })), nextCursor: null } }));
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} view={CaptureView} workspacePorts={{ runAnalysisKindList, runAnalysisProviderList }} />);
    try {
      await enterReadyCredential(user);
      await selectProjectScope(user);
      await waitFor(() => expect(current?.snapshot.projectScope.analysisKindDiscovery.status).toBe("success"));
      act(() => current?.commands.projectScope.selectAnalysisKind(testAnalysisKindRef("first")));
      await waitFor(() => expect(pending.some(request => request.kind === "first")).toBe(true));
      act(() => current?.commands.projectScope.selectAnalysisKind(testAnalysisKindRef("middle")));
      await waitFor(() => expect(pending.some(request => request.kind === "newest")).toBe(true));
      const newest = pending.find(request => request.kind === "newest");
      expect(pending.filter(request => request.kind === "newest")).toHaveLength(1);
      expect(newest?.signal.aborted).toBe(false);
      newest?.finish({ status: "success", httpStatus: 200, response: { providers: [], nextCursor: null } });
      await waitFor(() => expect(current?.snapshot.analysisProvider.state).toMatchObject({ status: "success", analysisKindRef: "newest" }));
      expect(current?.snapshot.projectScope.selectedAnalysisKindRef).toBe("newest");
    } finally {
      for (const request of pending) request.finish({ status: "success", httpStatus: 200, response: { providers: [], nextCursor: null } });
    }
  });

  it("loads an idle selected user's Projects without refreshing loaded data", async () => {
    const user = userEvent.setup();
    const runProjectList = vi.fn(async (): Promise<ProjectListResult> => ({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: PROJECT_LIST_RESPONSE_SCHEMA_ID,
        projects: [testProject("project:alpha")],
        nextCursor: null
      }
    }));
    render(<Workspace
      runtimeConfig={RUNTIME_CONFIG}
      workspacePorts={{ runProjectList }}
      view={SelectedUserProjectLoadView}
    />);
    await enterReadyCredential(user);
    const showProjects = screen.getByRole("button", {
      name: "Show current user's Projects"
    });

    await user.click(showProjects);
    await screen.findByRole("option", { name: "project:alpha" });
    expect(runProjectList).toHaveBeenCalledOnce();

    await user.click(showProjects);
    expect(runProjectList).toHaveBeenCalledOnce();
  });

  it("advances through complete singleton discoveries without extra choices", async () => {
    const user = userEvent.setup();
    const runProjectList = vi.fn(async (): Promise<ProjectListResult> => ({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: PROJECT_LIST_RESPONSE_SCHEMA_ID,
        projects: [testProject("project:alpha")],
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
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runProjectList, runAnalysisKindList, runJobList }}
      />
    );
    await enterReadyCredential(user);

    await user.click(screen.getByRole("button", { name: "Refresh projects" }));

    await waitFor(() => {
      expect(projectScopeSelect().value).toBe("project:alpha");
      expect(
        (screen.getByLabelText("Analysis kind") as HTMLSelectElement).value
      ).toBe("nmr");
      expect((getJobListRadio("job:first") as HTMLInputElement).checked).toBe(
        true
      );
    });
    expect(runAnalysisKindList).toHaveBeenCalledOnce();
    expect(runJobList).toHaveBeenCalledOnce();
    await waitFor(() => {
      const snapshots = developerRequestSnapshots();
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
          projects: [testProject("project:first")],
          nextCursor: testProjectListCursor("page_two")
        }
      })
      .mockImplementationOnce(
        () => new Promise((resolve) => { resolveSecondPage = resolve; })
      );
    render(
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runProjectList }}
      />
    );
    await enterReadyCredential(user);

    await user.click(screen.getByRole("button", { name: "Refresh projects" }));
    await waitFor(() => expect(screen.getByLabelText("Project")).toBeTruthy());
    const loadMore = screen.getByRole("button", { name: "Load more projects" });
    await user.click(loadMore);
    const loading = screen.getByRole("button", { name: "Load more projects" });
    expect(loading).toBe(loadMore);
    expect((loading as HTMLButtonElement).disabled).toBe(true);
    expect(loading.getAttribute("aria-busy")).toBe("true");
    expect(document.activeElement).toBe(loading);
    resolveSecondPage({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: PROJECT_LIST_RESPONSE_SCHEMA_ID,
        projects: [testProject("project:second")],
        nextCursor: null
      }
    });

    await waitFor(() => {
      const values = Array.from(projectScopeSelect().options).map((option) => option.value);
      expect(values).toEqual(["", "project:first", "project:second"]);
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
          projects: [testProject("project:first")],
          nextCursor: testProjectListCursor("page_two")
        }
      })
      .mockImplementationOnce(() => new Promise(() => {}));
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runProjectList
    }} />);
    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Refresh projects" }));
    const obsoletePage = await screen.findByRole("button", {
      name: "Load more projects"
    });
    const refresh = screen.getByRole("button", { name: "Refresh projects" });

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
          projects: [testProject("project:old")],
          nextCursor: null
        }
      })
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: {
          schemaId: PROJECT_LIST_RESPONSE_SCHEMA_ID,
          projects: [testProject("project:current")],
          nextCursor: null
        }
      });
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runProjectList
    }} />);
    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Refresh projects" }));
    const stale = await screen.findByLabelText("Project") as HTMLSelectElement;
    await user.selectOptions(stale, "project:old");

    await replaceCredential(user);
    await user.click(screen.getByRole("button", { name: "Refresh projects" }));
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
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runAnalysisKindList }}
      />
    );
    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Refresh projects" }));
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
      <Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ runProjectList }} />
    );
    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Refresh projects" }));
    await waitFor(() => {
      expect(screen.getByText("No projects are available for this credential.")).toBeTruthy();
    });
    await new Promise(resolve => setTimeout(resolve, 510));
    await user.click(screen.getByRole("button", { name: "Refresh projects" }));
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toBe("Project-list request failed.");
    });
  });

  it("shows every admitted Job detail when a Job is selected", async () => {
    const user = userEvent.setup();
    const specification = testJobSpecification(
      "13 C atoms; 1H NMR peaks at 7.4 and 3.2 ppm"
    );
    const item = await jobItemWithSpecification("job:first", specification);
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [item])
    }));
    const runJobRead = vi.fn(async (): Promise<JobReadResult> => ({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: JOB_READ_RESPONSE_SCHEMA_ID,
        job: item,
        specification
      }
    }));
    render(
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runJobList, runJobRead }}
      />
    );
    await enterReadyCredential(user);
    await selectProjectScope(user);

    await user.click(await findJobListRadio("job:first"));

    const details = screen.getByRole("region", { name: "Selected Job details" });
    expect(getJobListRadio("job:first").getAttribute("aria-controls")).toBe(
      details.id
    );
    expect(within(details).getByLabelText("job:first")).toBeTruthy();
    const selectedDescription = within(details).getByLabelText(
      "Job description"
    ) as HTMLTextAreaElement;
    const selectedInput = within(details).getByLabelText(
      "Selected Job analysis input"
    ) as HTMLTextAreaElement;
    expect(selectedDescription.value).toBe("Proton reference calculation");
    expect(selectedInput.value).toBe(specification);
    const createJob = screen.getByRole("region", { name: "Create job" });
    const createDescription = within(createJob).getByLabelText("New Job description");
    const createInput = within(createJob).getByLabelText("Analysis input");
    expect(selectedDescription.className).toBe(createDescription.className);
    expect(selectedInput.className).toBe(createInput.className);
    expect(within(details).getByText("Reference")).toBeTruthy();
    expect(within(details).getByText("State")).toBeTruthy();
    expect(within(details).queryByText("Job reference")).toBeNull();
    expect(within(details).queryByText("Job lifecycle")).toBeNull();
    const createOrder = createDescription.compareDocumentPosition(createInput);
    const selectedOrder = selectedDescription.compareDocumentPosition(
      selectedInput
    );
    expect(selectedOrder).toBe(createOrder);
    expect(createOrder).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(runJobRead).toHaveBeenCalledWith(expect.objectContaining({
      signedRequest: expect.objectContaining({
        method: "GET",
        url: "https://api.example.test/v1/jobs/job:first"
      })
    }));
    expect(within(details).getByText(/Open/)).toBeTruthy();
    expect(within(details).getByText(/2026-07-13T09:00:00Z/)).toBeTruthy();
    expect(within(details).getByText("project:alpha")).toBeTruthy();
    expect(within(details).getByText("nmr")).toBeTruthy();
    expect(within(details).getByText("principal:one")).toBeTruthy();
    expect(within(details).getByText("operation:job:first")).toBeTruthy();
    expect(within(details).getByLabelText(item.requestFingerprint)).toBeTruthy();
    expect(within(details).getByLabelText(item.specificationFingerprint))
      .toBeTruthy();
  });

  it("derives and discards a Job draft without disturbing its Analysis context", async () => {
    const user = userEvent.setup();
    const specification = testJobSpecification("Copied analysis input");
    const item = await jobItemWithSpecification("job:first", specification);
    let currentView: WorkspaceViewProps | undefined;
    const CaptureWorkspaceView = forwardRef<
      CredentialImportViewHandle,
      WorkspaceViewProps
    >(function CaptureWorkspaceView(props, ref) {
      currentView = props;
      return <PanelWorkspaceView {...props} ref={ref} />;
    });
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [item])
    }));
    const runJobRead = vi.fn(async (): Promise<JobReadResult> => ({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: JOB_READ_RESPONSE_SCHEMA_ID,
        job: item,
        specification
      }
    }));
    const runAnalysisProviderList = vi.fn(async (): Promise<
      AnalysisProviderListResult
    > => ({
      status: "success",
      httpStatus: 200,
      response: { providers: [], nextCursor: null }
    }));

    render(<Workspace
      runtimeConfig={RUNTIME_CONFIG}
      view={CaptureWorkspaceView}
      workspacePorts={{
        runJobList,
        runJobRead,
        runAnalysisProviderList
      }}
    />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await selectAnalysisKind(user);
    await waitFor(() => expect(runAnalysisProviderList).toHaveBeenCalled());
    await user.click(await findJobListRadio("job:first"));
    await waitFor(() => expect(
      currentView?.snapshot.jobScoped.selectedJob?.specification
    ).toBe(specification));
    const providerContext = currentView?.snapshot.analysisProvider;
    const providerCallCount = runAnalysisProviderList.mock.calls.length;

    const selected = currentView?.snapshot.jobScoped.selectedJob;
    const candidate = currentView?.snapshot.jobCreate.workflow;
    if (selected === undefined || candidate?.tag !== "editing") {
      throw new Error("Expected an editable draft and a loaded selected Job.");
    }
    act(() => {
      expect(currentView?.commands.jobCreate.startFromSelected(
        candidate,
        selected
      )).toBe(true);
    });
    await waitFor(() => expect(currentView?.snapshot.jobCreate.workflow)
      .toMatchObject({
        tag: "editing",
        draft: {
          analysisKindSelection: { ref: item.analysisKindRef },
          description: item.description,
          specification
        }
      }));
    expect(runAnalysisProviderList).toHaveBeenCalledTimes(providerCallCount);

    const derived = currentView?.snapshot.jobCreate.workflow;
    if (derived?.tag !== "editing") {
      throw new Error("Expected the derived Job draft.");
    }
    act(() => {
      expect(currentView?.commands.jobCreate.discardDraft(derived)).toBe(true);
    });
    await waitFor(() => {
      expect(currentView?.snapshot.jobCreate.workflow).toMatchObject({
        tag: "editing",
        draft: {
          analysisKindSelection: { ref: item.analysisKindRef },
          description: "",
          specification: ""
        }
      });
      expect(currentView?.snapshot.analysisProvider).toEqual(providerContext);
      expect(runAnalysisProviderList).toHaveBeenCalledTimes(providerCallCount);
    });
  });

  it.each(["source-change", "kind-change"])("handles %s during an accepted draft's provider refresh", async (change) => {
    const user = userEvent.setup();
    const specification = testJobSpecification("Copied analysis input");
    const first = { ...await jobItemWithSpecification("job:first", specification), analysisKindRef: testAnalysisKindRef("other") };
    const second = await jobItemWithSpecification("job:second", specification);
    let current: WorkspaceViewProps | undefined;
    const CaptureView = forwardRef<CredentialImportViewHandle, WorkspaceViewProps>(function CaptureView(props, ref) {
      current = props;
      return <PanelWorkspaceView {...props} ref={ref} />;
    });
    const pending: Array<{ kind: string | null; finish: (result: AnalysisProviderListResult) => void }> = [];
    let callbackEnabled = true;
    const onProviderAbort = vi.fn(() => {
      if (!callbackEnabled) return;
      if (change === "source-change") current?.commands.jobList.select(second.jobRef);
      else current?.commands.projectScope.selectAnalysisKind(testAnalysisKindRef("nmr"));
    });
    const runAnalysisProviderList = vi.fn((request: Parameters<typeof import("../../../src/api/analysis-provider-list").runAnalysisProviderList>[0]) =>
      new Promise<AnalysisProviderListResult>(finish => {
        const kind = new URL(request.signedRequest.url).searchParams.get("analysis_kind_ref");
        pending.push({ kind, finish });
        if (kind === "nmr" && pending.filter(entry => entry.kind === "nmr").length === 1) {
          request.signal.addEventListener("abort", onProviderAbort, { once: true });
        }
      }));
    const runAnalysisKindList = vi.fn(async (): Promise<AnalysisKindListResult> => ({ status: "success", httpStatus: 200,
      response: { schemaId: ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID, projectRef: testProjectRef("project:alpha"),
        analysisKinds: ["nmr", "other"].map(ref => ({ analysisKindRef: testAnalysisKindRef(ref), name: ref })), nextCursor: null } }));
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({ status: "success", httpStatus: 200,
      response: validJobListResponse("project:alpha", [first, second]) }));
    const runJobRead = vi.fn(async (request: Parameters<typeof import("../../../src/api/job-read").runJobRead>[0]): Promise<JobReadResult> => ({
      status: "success", httpStatus: 200, response: { schemaId: JOB_READ_RESPONSE_SCHEMA_ID,
        job: decodeURIComponent(request.signedRequest.url).includes("job:second") ? second : first, specification } }));
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} view={CaptureView} workspacePorts={{ runJobList, runJobRead, runAnalysisKindList, runAnalysisProviderList }} />);
    try {
      await enterReadyCredential(user);
      await selectProjectScope(user);
      await waitFor(() => expect(Array.from((screen.getByLabelText("Analysis kind") as HTMLSelectElement).options)
        .some(option => option.value === "nmr")).toBe(true));
      await selectAnalysisKind(user, "nmr");
      await waitFor(() => expect(pending.some(request => request.kind === "nmr")).toBe(true));
      await user.click(await findJobListRadio("job:first"));
      await waitFor(() => expect(current?.snapshot.jobScoped.selectedJob?.specification).toBe(specification));
      const candidate = current?.snapshot.jobCreate.workflow;
      const selected = current?.snapshot.jobScoped.selectedJob;
      if (candidate?.tag !== "editing" || selected === undefined) throw new Error("Expected a selected Job and editable draft.");
      act(() => expect(current?.commands.jobCreate.startFromSelected(candidate, selected)).toBe(true));
      expect(onProviderAbort).toHaveBeenCalledOnce();
      if (change === "source-change") {
        await waitFor(() => expect(pending.some(request => request.kind === "other")).toBe(true));
        await waitFor(() => expect(current?.snapshot.jobScoped.selectedJob?.target.selection).toBe(second.jobRef));
        pending.find(request => request.kind === "other")?.finish({ status: "success", httpStatus: 200, response: { providers: [], nextCursor: null } });
        await waitFor(() => expect(current?.snapshot.analysisProvider.state).toMatchObject({ status: "success", analysisKindRef: "other" }));
        expect(current?.snapshot.jobCreate.workflow).toMatchObject({ tag: "editing", draft: { specification, analysisKindSelection: { ref: "other" } } });
      } else {
        expect(pending.some(request => request.kind === "other")).toBe(false);
        await waitFor(() => expect(pending.filter(request => request.kind === "nmr")).toHaveLength(2));
        pending.filter(request => request.kind === "nmr")[1]?.finish({ status: "success", httpStatus: 200, response: { providers: [], nextCursor: null } });
        await waitFor(() => expect(current?.snapshot.analysisProvider.state).toMatchObject({ status: "success", analysisKindRef: "nmr" }));
        await waitFor(() => expect(current?.snapshot.jobCreate.workflow).toMatchObject({ tag: "editing", draft: { specification, analysisKindSelection: { ref: "nmr" } } }));
      }
    } finally {
      callbackEnabled = false;
      for (const request of pending) request.finish({ status: "success", httpStatus: 200, response: { providers: [], nextCursor: null } });
    }
  });

  it("keeps selected Job facts visible while analysis input is retried", async () => {
    const user = userEvent.setup();
    const specification = testJobSpecification(
      "13 C atoms; 1H NMR peaks at 7.4 and 3.2 ppm"
    );
    const item = await jobItemWithSpecification("job:first", specification);
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [item])
    }));
    const runJobRead = vi
      .fn<() => Promise<JobReadResult>>()
      .mockResolvedValueOnce({
        status: "network-error",
        message: "Job-read request failed."
      })
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: {
          schemaId: JOB_READ_RESPONSE_SCHEMA_ID,
          job: item,
          specification
        }
      });
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobRead
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);

    const details = await screen.findByRole("region", {
      name: "Selected Job details"
    });
    expect(await within(details).findByText("Job-read request failed."))
      .toBeTruthy();
    expect(within(details).getByLabelText("job:first")).toBeTruthy();
    await user.click(within(details).getByRole("button", {
      name: "Try loading analysis input again"
    }));

    const retriedDetails = await screen.findByRole("region", {
      name: "Selected Job details"
    });
    expect((await within(retriedDetails).findByLabelText(
      "Selected Job analysis input"
    ) as HTMLTextAreaElement).value).toBe(specification);
    expect(runJobRead).toHaveBeenCalledTimes(2);
  });

  it.each([
    {
      mismatch: "another Project",
      revise: (item: JobListItem) => ({
        ...item,
        projectRef: testProjectRef("project:other")
      })
    },
    {
      mismatch: "another Job in the same Project",
      revise: (item: JobListItem) => ({
        ...item,
        jobRef: requireJobRef(
          "test Job",
          "job:22222222222222222222222222222222"
        )
      })
    }
  ])("rejects Job detail returned for $mismatch", async ({ revise }) => {
    const user = userEvent.setup();
    const specification = testJobSpecification(
      "13 C atoms; 1H NMR peaks at 7.4 and 3.2 ppm"
    );
    const item = await jobItemWithSpecification("job:first", specification);
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [item])
    }));
    const runJobRead = vi.fn(async (): Promise<JobReadResult> => ({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: JOB_READ_RESPONSE_SCHEMA_ID,
        job: revise(item),
        specification
      }
    }));
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobRead
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);

    const details = await screen.findByRole("region", {
      name: "Selected Job details"
    });
    expect(await within(details).findByText(
      "The API returned details for a different Job."
    )).toBeTruthy();
    const rejectedDetails = screen.getByRole("region", {
      name: "Selected Job details"
    });
    expect(within(rejectedDetails).getByLabelText("job:first")).toBeTruthy();
    expect(within(rejectedDetails).queryByLabelText("Selected Job analysis input"))
      .toBeNull();
    expect(within(rejectedDetails).getByRole("button", {
      name: "Try loading analysis input again"
    })).toBeTruthy();
    const developerDetails = developerRequestSnapshots().find(
      (snapshot) => snapshot.owner === "job-read"
    );
    expect(developerDetails.outcome).toEqual({
      kind: "client",
      cause: "malformed-response",
      responseStatus: 200,
      message: "The API returned details for a different Job."
    });
  });

  it("records Job detail that conflicts with the selected identity", async () => {
    const user = userEvent.setup();
    const specification = testJobSpecification(
      "13 C atoms; 1H NMR peaks at 7.4 and 3.2 ppm"
    );
    const item = await jobItemWithSpecification("job:first", specification);
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [item])
    }));
    let resolveJobRead!: (result: JobReadResult) => void;
    let jobReadSignal: AbortSignal | undefined;
    const runJobRead = vi.fn(
      (request: SignedJobReadRequest) => new Promise<JobReadResult>((resolve) => {
        jobReadSignal = request.signal;
        resolveJobRead = resolve;
      })
    );
    const runJobAnalysisResultList = vi.fn();
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobRead,
      runJobAnalysisResultList
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await waitFor(() => expect(runJobRead).toHaveBeenCalledOnce());
    expect(runJobAnalysisResultList).not.toHaveBeenCalled();
    resolveJobRead({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: JOB_READ_RESPONSE_SCHEMA_ID,
        job: {
          ...item,
          operationRef: testOperationRef("operation:conflicting")
        },
        specification
      }
    });

    const details = await screen.findByRole("region", {
      name: "Selected Job details"
    });
    expect(await within(details).findByText(/conflicting identity details/))
      .toBeTruthy();
    expect(within(details).queryByLabelText("Selected Job analysis input"))
      .toBeNull();
    expect(jobReadSignal?.aborted).toBe(false);
    expect(runJobAnalysisResultList).not.toHaveBeenCalled();
    const results = screen.getByRole("region", { name: "Analysis results" });
    expect(within(results).getByText(
      /Results are unavailable because identity details conflict/
    )).toBeTruthy();
    expect(within(results).queryByRole("status")).toBeNull();
    expect(within(results).getByRole("button", {
      name: "Refresh results"
    }).getAttribute("aria-disabled")).toBe("true");
    const developerDetails = developerRequestSnapshots().find(
      (snapshot) => snapshot.owner === "job-read"
    );
    expect(developerDetails.outcome).toEqual({
      kind: "client",
      cause: "aggregation-conflict",
      responseStatus: 200,
      message: "The selected Job was returned with conflicting identity details."
    });
  });

  it("does not publish analysis input returned for an earlier selection", async () => {
    const user = userEvent.setup();
    const firstSpecification = testJobSpecification(
      "first Job analysis input"
    );
    const secondSpecification = testJobSpecification(
      "second Job analysis input"
    );
    const first = await jobItemWithSpecification(
      "job:first",
      firstSpecification
    );
    const second = await jobItemWithSpecification(
      "job:second",
      secondSpecification
    );
    let firstSignal: AbortSignal | undefined;
    let resolveFirst!: (result: JobReadResult) => void;
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [first, second])
    }));
    const runJobRead = vi.fn((request: SignedJobReadRequest) => {
      if (request.signedRequest.url.endsWith("/job:first")) {
        firstSignal = request.signal;
        return new Promise<JobReadResult>((resolve) => { resolveFirst = resolve; });
      }
      return Promise.resolve<JobReadResult>({
        status: "success",
        httpStatus: 200,
        response: {
          schemaId: JOB_READ_RESPONSE_SCHEMA_ID,
          job: second,
          specification: secondSpecification
        }
      });
    });
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobRead
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    await waitFor(() => expect(runJobRead).toHaveBeenCalledTimes(1));
    expect(screen.getByText("Loading analysis input.")).toBeTruthy();
    await user.click(getJobListRadio("job:second"));

    expect(firstSignal?.aborted).toBe(true);
    resolveFirst({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: JOB_READ_RESPONSE_SCHEMA_ID,
        job: first,
        specification: firstSpecification
      }
    });
    expect((await screen.findByLabelText(
      "Selected Job analysis input"
    ) as HTMLTextAreaElement).value).toBe("second Job analysis input");
  });

  it("does not let older Job details replace a newer list observation", async () => {
    const user = userEvent.setup();
    const specification = testJobSpecification("current analysis input");
    const older = await jobItemWithSpecification("job:first", specification);
    const newer = {
      ...older,
      description: requireJobDescription(
        "newer Job description",
        "Newer list description"
      )
    };
    const other = jobItem("job:other");
    let firstSignal: AbortSignal | undefined;
    let resolveFirst!: (result: JobReadResult) => void;
    let resolveSecond!: (result: JobReadResult) => void;
    const runJobList = vi
      .fn<() => Promise<JobListResult>>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse("project:alpha", [older, other])
      })
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse("project:alpha", [newer, other])
      });
    const runJobRead = vi
      .fn<(request: SignedJobReadRequest) => Promise<JobReadResult>>()
      .mockImplementationOnce((request) => {
        firstSignal = request.signal;
        return new Promise((resolve) => { resolveFirst = resolve; });
      })
      .mockImplementationOnce(() => {
        return new Promise((resolve) => { resolveSecond = resolve; });
      });
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobRead
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    await waitFor(() => expect(runJobRead).toHaveBeenCalledOnce());

    await user.click(screen.getByRole("button", { name: "Refresh jobs" }));

    expect(firstSignal?.aborted).toBe(true);
    expect((screen.getByLabelText(
      "Job description"
    ) as HTMLTextAreaElement).value).toBe("Newer list description");

    await act(async () => {
      resolveFirst({
        status: "success",
        httpStatus: 200,
        response: {
          schemaId: JOB_READ_RESPONSE_SCHEMA_ID,
          job: older,
          specification
        }
      });
    });
    await waitFor(() => expect(runJobRead).toHaveBeenCalledTimes(2));
    expect(screen.getByText("Loading analysis input.")).toBeTruthy();
    expect((screen.getByLabelText(
      "Job description"
    ) as HTMLTextAreaElement).value).toBe("Newer list description");

    await act(async () => {
      resolveSecond({
        status: "success",
        httpStatus: 200,
        response: {
          schemaId: JOB_READ_RESPONSE_SCHEMA_ID,
          job: newer,
          specification
        }
      });
    });
    expect((screen.getByLabelText(
      "Selected Job analysis input"
    ) as HTMLTextAreaElement).value).toBe("current analysis input");
    expect((screen.getByLabelText(
      "Job description"
    ) as HTMLTextAreaElement).value).toBe("Newer list description");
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
    render(<Workspace
      runtimeConfig={RUNTIME_CONFIG}
      workspacePorts={{ runJobList, runJobDescriptionUpdate }}
      view={ReportingPanelView}
    />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    expect(screen.getByRole("button", { name: "Cancel Job" })).toBeTruthy();
    const editor = screen.getByLabelText("Job description");
    await user.clear(editor);
    await user.type(editor, description);
    await user.click(screen.getByRole("button", { name: "Save description" }));

    expect(within(screen.getByRole("region", {
      name: "Selected Job details"
    })).queryByText("Job job:first: Description saved.")).toBeNull();
    expect(within(screen.getByTestId("notification-probe"))
      .getAllByText("Job job:first: Description saved.")).toHaveLength(1);
    expect(runJobDescriptionUpdate).toHaveBeenCalledWith(expect.objectContaining({
      signedRequest: expect.objectContaining({
        method: "PATCH",
        url: "https://api.example.test/v1/jobs/job:first",
        body: JSON.stringify({ description })
      })
    }));
    expect((screen.getByLabelText(
      "Job description"
    ) as HTMLTextAreaElement).value).toBe(description);
    expect(getJobListRadio("job:first").closest("label")?.textContent)
      .toContain(description);
    const developerDetails = JSON.stringify(
      developerRequestSnapshot("job-description-update")
    );
    expect(developerDetails).not.toContain(description);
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
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      signSigningMaterial,
      runJobList,
      runJobDescriptionUpdate
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    signSigningMaterial.mockClear();
    const editor = screen.getByLabelText("Job description");
    const invalid = "invalid\u0000description";
    fireEvent.change(editor, { target: { value: invalid } });
    await user.click(screen.getByRole("button", { name: "Save description" }));

    expect((editor as HTMLTextAreaElement).value).toBe(invalid);
    expect(visibleNotifications().getByText(
      "Job job:first: Job description is invalid. Enter at least one Unicode character; null and invalid Unicode characters are not allowed."
    )).toBeTruthy();
    expect(document.activeElement).toBe(editor);
    expect(editor.getAttribute("aria-invalid")).toBe("true");
    expect(signSigningMaterial).not.toHaveBeenCalled();
    expect(runJobDescriptionUpdate).not.toHaveBeenCalled();

    fireEvent.change(editor, { target: { value: "Corrected description" } });
    expect(editor.getAttribute("aria-invalid")).toBeNull();
    expect(visibleNotifications().getAllByRole("button")).toHaveLength(1);
    expect(visibleNotifications().getByText(
      "Job job:first: Job description is invalid. Enter at least one Unicode character; null and invalid Unicode characters are not allowed."
    )).toBeTruthy();
  });

  it("preserves a local description draft without retaining a stale conflict", async () => {
    const user = userEvent.setup();
    const initial = jobItem("job:first");
    const remoteDescription = requireJobDescription(
      "remotely updated Job description",
      "Description loaded from the API"
    );
    const remotelyUpdated = { ...initial, description: remoteDescription };
    const laterRemoteDescription = requireJobDescription(
      "later remotely updated Job description",
      "Latest description loaded from the API"
    );
    const laterRemotelyUpdated = {
      ...initial,
      description: laterRemoteDescription
    };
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
        response: validJobListResponse("project:alpha", [remotelyUpdated])
      })
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse("project:alpha", [laterRemotelyUpdated])
      });
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));

    fireEvent.change(screen.getByLabelText("Job description"), {
      target: { value: "Local draft" }
    });
    await user.click(screen.getByRole("button", { name: "Refresh jobs" }));

    await screen.findByText(remoteDescription, { exact: false, selector: "p" });
    expect((screen.getByLabelText(
      "Job description"
    ) as HTMLTextAreaElement).value).toBe("Local draft");

    fireEvent.change(screen.getByLabelText("Job description"), {
      target: { value: initial.description }
    });
    await user.click(screen.getByRole("button", { name: "Refresh jobs" }));
    await waitFor(() => expect(runJobList).toHaveBeenCalledTimes(3));
    expect((screen.getByLabelText(
      "Job description"
    ) as HTMLTextAreaElement).value).toBe(initial.description);
    expect(screen.getByText(laterRemoteDescription, { exact: false, selector: "p" })).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Reset to saved description" }));
    expect((screen.getByLabelText(
      "Job description"
    ) as HTMLTextAreaElement).value).toBe(laterRemoteDescription);
    expect(screen.queryByText(laterRemoteDescription, { exact: false, selector: "p" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Job description"), {
      target: { value: "A new local draft" }
    });
    expect(screen.queryByText(laterRemoteDescription, { exact: false, selector: "p" })).toBeNull();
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
        httpStatus: 400,
        problem: {
          status: 400,
          title: "Bad request: description violates its schema"
        },
        problemSource: "problem-json"
      })
    );
    render(<Workspace
      runtimeConfig={RUNTIME_CONFIG}
      workspacePorts={{ runJobList, runJobDescriptionUpdate }}
      view={ReportingPanelView}
    />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    const editor = screen.getByLabelText("Job description");
    await user.clear(editor);
    await user.type(editor, "Rejected edit");
    await user.click(screen.getByRole("button", { name: "Save description" }));

    const inlineFailureMessage =
      "Description was not changed (400): Bad request: description violates its schema";
    const report = await within(screen.getByTestId("notification-probe"))
      .findByText(
        "Job job:first: Description was not changed (400): Bad request: description violates its schema"
      );
    expect(report.dataset.tone).toBe("error");
    expect(within(screen.getByRole("region", {
      name: "Selected Job details"
    })).queryByText(inlineFailureMessage)).toBeNull();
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
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobDescriptionUpdate
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    const editor = screen.getByLabelText("Job description");
    await user.clear(editor);
    await user.type(editor, "Pending edit");
    await user.click(screen.getByRole("button", { name: "Save description" }));
    await waitFor(() => expect(runJobDescriptionUpdate).toHaveBeenCalledOnce());
    const save = screen.getByRole("button", { name: "Save description" });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    expect(save.getAttribute("aria-busy")).toBe("true");

    expect(handoffWasGuarded).toBe(true);
    expect((getJobListRadio("job:second") as HTMLInputElement).disabled)
      .toBe(true);
    expect((screen.getByRole("button", { name: "Replace" }) as HTMLButtonElement)
      .disabled).toBe(true);
    expect(screen.getByText(
      "Finish or resolve the current Job change before replacing or forgetting its signing credential."
    )).toBeTruthy();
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
    await findNotification("Job job:first: Description saved.");
    expect((getJobListRadio("job:second") as HTMLInputElement).disabled)
      .toBe(false);
  });

  it("requires a fresh description observation and deliberate save after an unconfirmed PATCH", async () => {
    const user = userEvent.setup();
    const initial = jobItem("job:first");
    const remote = { ...initial, description: requireJobDescription(
      "remote description", "Another actor's saved description"
    ) };
    let resolveRefresh!: (result: JobListResult) => void;
    const runJobList = vi.fn<() => Promise<JobListResult>>()
      .mockResolvedValueOnce({
        status: "success", httpStatus: 200,
        response: validJobListResponse("project:alpha", [initial, jobItem("job:second")])
      })
      .mockImplementationOnce(() => new Promise((resolve) => { resolveRefresh = resolve; }));
    const runJobDescriptionUpdate = vi
      .fn<(request: SignedJobDescriptionUpdateRequest) => Promise<JobDescriptionUpdateResult>>()
      .mockResolvedValueOnce({
        status: "unconfirmed", cause: "network-error",
        message: "The description outcome is unknown."
      })
      .mockResolvedValueOnce({
        status: "success", httpStatus: 200,
        response: {
          schemaId: JOB_DESCRIPTION_UPDATE_RESPONSE_SCHEMA_ID,
          job: { ...remote, description: requireJobDescription("replacement", "Different edit") }
        }
      });
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList, runJobDescriptionUpdate
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    const editor = screen.getByLabelText("Job description");
    fireEvent.change(editor, { target: { value: "Unconfirmed edit" } });
    await user.click(screen.getByRole("button", { name: "Save description" }));
    const detachedPause = await screen.findByRole("button", {
      name: "Pause description recovery"
    });
    expect(screen.queryByRole("button", { name: "Retry same description" })).toBeNull();
    expect((getJobListRadio("job:second") as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Replace" }) as HTMLButtonElement).disabled).toBe(true);
    const save = screen.getByRole("button", { name: "Save description" });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(save);
    fireEvent.change(editor, { target: { value: "Different edit" } });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(save);
    expect(runJobDescriptionUpdate).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "Refresh jobs" }));
    await waitFor(() => expect(runJobList).toHaveBeenCalledTimes(2));
    expect((save as HTMLButtonElement).disabled).toBe(true);
    resolveRefresh({
      status: "success", httpStatus: 200,
      response: validJobListResponse("project:alpha", [remote, jobItem("job:second")])
    });
    await waitFor(() => expect((save as HTMLButtonElement).disabled).toBe(false));
    expect(screen.getByText(remote.description, { exact: false, selector: "p" })).toBeTruthy();
    expect((editor as HTMLTextAreaElement).value).toBe("Different edit");
    expect(runJobDescriptionUpdate).toHaveBeenCalledTimes(1);
    expect((save as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(detachedPause);
    expect(screen.queryByRole("button", { name: "Resume description recovery" })).toBeNull();

    await user.click(save);
    await findNotification("Job job:first: Description saved.");
    expect(runJobDescriptionUpdate).toHaveBeenCalledTimes(2);
    const replacement = runJobDescriptionUpdate.mock.calls[1]?.[0];
    expect(replacement?.signedRequest.method).toBe("PATCH");
    expect(replacement?.signedRequest.url).toBe(
      runJobDescriptionUpdate.mock.calls[0]?.[0].signedRequest.url
    );
    expect(replacement?.expectedApiOrigin).toBe("https://api.example.test");
    expect(replacement?.expectedJob.jobRef).toBe(initial.jobRef);
    expect(replacement?.expectedJob.projectRef).toBe(initial.projectRef);
    expect(JSON.parse(replacement!.signedRequest.body)).toEqual({ description: "Different edit" });
  });

  it("rejects a detached description discard after tracking resumes", async () => {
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
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobDescriptionUpdate
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    const editor = screen.getByLabelText("Job description");
    await user.clear(editor);
    await user.type(editor, "Unconfirmed edit");
    await user.click(screen.getByRole("button", { name: "Save description" }));
    await screen.findByRole("button", { name: "Pause description recovery" });
    await user.click(screen.getByRole("button", {
      name: "Pause description recovery"
    }));
    const detachedDiscard = screen.getByRole("button", {
      name: "Discard description recovery"
    });
    const detachedResume = screen.getByRole("button", {
      name: "Resume description recovery"
    });

    await user.click(detachedResume);
    const currentPause = screen.getByRole("button", {
      name: "Pause description recovery"
    });
    expect(screen.getByRole("button", {
      name: "Pause description recovery"
    })).toBeTruthy();
    fireEvent.click(detachedResume);
    fireEvent.click(detachedDiscard);

    expect(screen.getByRole("button", {
      name: "Pause description recovery"
    })).toBeTruthy();
    await user.click(currentPause);
    expect(screen.getByRole("button", {
      name: "Resume description recovery"
    })).toBeTruthy();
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
      <Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={ports} />
    );
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    const editor = screen.getByLabelText("Job description");
    await user.clear(editor);
    await user.type(editor, "Uncertain description");
    await user.click(screen.getByRole("button", { name: "Save description" }));
    await findNotification(/The description outcome is unknown\./u);

    rerender(
      <Workspace
        runtimeConfig={{ nmrApiOrigin: "https://next-api.example.test" }}
        workspacePorts={ports}
      />
    );

    const recovery = await screen.findByRole("region", {
      name: "Description update recovery"
    });
    expect(within(recovery).getByLabelText("job:first")).toBeTruthy();
    expect(within(recovery).getByText("project:alpha")).toBeTruthy();
    expect(within(recovery).getByText("https://api.example.test")).toBeTruthy();

    await user.click(within(recovery).getByRole("button", {
      name: "Pause description recovery"
    }));
    const loadProjects = await screen.findByRole("button", {
      name: "Refresh projects"
    });
    expect((loadProjects as HTMLButtonElement).disabled).toBe(false);
  });

  it("keeps stopped description recovery separate from another authority's Job", async () => {
    const user = userEvent.setup();
    const sameJobRef = "job:same";
    const runJobList = vi.fn(async (request: SignedJobListRequest):
      Promise<JobListResult> => {
      const requestedProject = new URL(request.signedRequest.url)
        .searchParams.get("project_ref") ?? "";
      const project = testProjectRef(requestedProject);
      return {
        status: "success",
        httpStatus: 200,
        response: validJobListResponse(requestedProject, [{
          ...jobItem(sameJobRef),
          projectRef: project,
          description: requireJobDescription(
            "authority-specific description",
            requestedProject === "project:alpha"
              ? "Alpha description"
              : "Next description"
          )
        }])
      };
    });
    const runJobDescriptionUpdate = vi.fn(
      async (): Promise<JobDescriptionUpdateResult> => ({
        status: "unconfirmed",
        cause: "network-error",
        message: "The description outcome is unknown."
      })
    );
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobDescriptionUpdate
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:same"));
    const editor = screen.getByLabelText("Job description");
    await user.clear(editor);
    await user.type(editor, "Unconfirmed edit");
    await user.click(screen.getByRole("button", { name: "Save description" }));
    await user.click(await screen.findByRole("button", {
      name: "Pause description recovery"
    }));

    await user.selectOptions(projectScopeSelect(), "project:next");
    await user.click(await findJobListRadio("job:same"));

    const details = screen.getByRole("region", { name: "Selected Job details" });
    expect(within(details).getByDisplayValue("Next description")).toBeTruthy();
    const recovery = screen.getByRole("region", {
      name: "Description update recovery"
    });
    expect(within(recovery).getByText("project:alpha")).toBeTruthy();
    expect((within(recovery).getByRole("button", {
      name: "Resume description recovery"
    }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("records stopped waiting when an origin change aborts a description handoff", async () => {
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
      <Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={ports} />
    );
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    const editor = screen.getByLabelText("Job description");
    await user.clear(editor);
    await user.type(editor, "Pending description");
    await user.click(screen.getByRole("button", { name: "Save description" }));
    await waitFor(() => expect(runJobDescriptionUpdate).toHaveBeenCalledOnce());

    rerender(
      <Workspace
        runtimeConfig={{ nmrApiOrigin: "https://next-api.example.test" }}
        workspacePorts={ports}
      />
    );
    await user.click(screen.getByRole("button", {
      name: "Verify API authentication"
    }));
    await waitFor(() => expect(runAuthenticationVerification).toHaveBeenCalledOnce());

    expect(developerRequestSnapshot("job-description-update").outcome)
      .toMatchObject({ cause: "stopped-waiting" });
    const report = visibleNotifications().getAllByText(/^Job job:first:/);
    expect(report).toHaveLength(1);
    rerender(<Workspace runtimeConfig={{ nmrApiOrigin: "https://next-api.example.test" }} workspacePorts={ports} />);
    expect(visibleNotifications().getAllByText(/^Job job:first:/)).toHaveLength(1);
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
      <Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={ports} />
    );
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    const editor = screen.getByLabelText("Job description");
    await user.clear(editor);
    await user.type(editor, "Pending signature");
    signSigningMaterial.mockImplementationOnce(() => new Promise<never>(() => {}));
    await user.click(screen.getByRole("button", { name: "Save description" }));
    await screen.findByRole("button", { name: "Cancel preparation" });
    expect(screen.getByRole("button", { name: "Refresh jobs" })
      .getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByText(
      "Finish updating the description before loading Jobs."
    )).toBeTruthy();
    const detachedCancel = screen.getByRole("button", {
      name: "Cancel preparation"
    });
    await user.click(detachedCancel);
    expect(runJobDescriptionUpdate).not.toHaveBeenCalled();
    expect((screen.getByRole("button", {
      name: "Save description"
    }) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByRole("button", {
      name: "Refresh jobs"
    }) as HTMLButtonElement).disabled).toBe(false);

    signSigningMaterial.mockImplementationOnce(() => new Promise<never>(() => {}));
    await user.click(screen.getByRole("button", { name: "Save description" }));
    await screen.findByRole("button", { name: "Cancel preparation" });
    fireEvent.click(detachedCancel);
    expect(screen.getByRole("button", { name: "Save description" }).getAttribute("aria-busy")).toBe("true");
    expect(runJobDescriptionUpdate).not.toHaveBeenCalled();

    rerender(
      <Workspace
        runtimeConfig={{ nmrApiOrigin: "https://next-api.example.test" }}
        workspacePorts={ports}
      />
    );

    expect(screen.queryByRole("region", {
      name: "Description update recovery"
    })).toBeNull();
    expect(runJobDescriptionUpdate).not.toHaveBeenCalled();
  });

  it("resolves an unconfirmed description after a fresh matching observation", async () => {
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
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobDescriptionUpdate
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    const editor = screen.getByLabelText("Job description");
    await user.clear(editor);
    await user.type(editor, desired);
    await user.click(screen.getByRole("button", { name: "Save description" }));
    await findNotification(/The description outcome is unknown\./u);

    await user.click(screen.getByRole("button", { name: "Refresh jobs" }));

    await waitFor(() => expect(developerRequestSnapshot("job-list")).toMatchObject({
      owner: "job-list",
      outcome: { kind: "response", status: 200 }
    }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Pause description recovery" })).toBeNull());
    expect((screen.getByRole("button", { name: "Save description" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByText("Job job:first: Description saved.")).toBeNull();
    expect(runJobDescriptionUpdate).toHaveBeenCalledTimes(1);
    expect((editor as HTMLTextAreaElement).value).toBe(desired);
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
    const runJobDescriptionUpdate = vi.fn();
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobDescriptionUpdate
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    const description = screen.getByLabelText("Job description");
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
    const loading = screen.getByRole("button", { name: "Load more jobs" });
    expect(loading).toBe(loadMore);
    expect((loading as HTMLButtonElement).disabled).toBe(true);
    expect(loading.getAttribute("aria-busy")).toBe("true");
    expect(document.activeElement).toBe(loading);
    const refreshJobs = screen.getByRole("button", { name: "Refresh jobs" });
    expect(refreshJobs.getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByText("Selected project")).toBeTruthy();
    expect((saveDescription as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(saveDescription);
    expect(runJobDescriptionUpdate).not.toHaveBeenCalled();
    resolveSecondPage({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [secondJob], null)
    });
    await waitFor(() => expect(screen.getByText("2 jobs.")).toBeTruthy());
    expect((getJobListRadio("job:first") as HTMLInputElement).checked).toBe(
      true
    );
    expect((screen.getByRole("button", {
      name: "Save description"
    }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByRole("button", { name: "Cancel Job" })).toBeTruthy();
    expect(within(screen.getByRole("region", {
      name: "Selected Job details"
    })).getByDisplayValue("Updated while paging")).toBeTruthy();
    const developerDetails = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    expect(developerDetails.value).toContain("cursor=%5Bredacted%5D");
    expect(developerDetails.value).not.toContain("page_two");
  });

  it("admits only one same-tick Job refresh", async () => {
    const user = userEvent.setup();
    let resolveList!: (result: JobListResult) => void;
    const runJobList = vi.fn(
      () => new Promise<JobListResult>((resolve) => { resolveList = resolve; })
    );
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ runJobList }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    const refresh = screen.getByRole("button", { name: "Refresh jobs" });
    expect(refresh.getAttribute("aria-busy")).toBe("true");

    fireEvent.click(refresh);
    fireEvent.click(refresh);

    await waitFor(() => expect(runJobList).toHaveBeenCalledOnce());
    resolveList({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [])
    });
    await screen.findByText("No jobs.");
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
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ runJobList }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    const stale = await findJobListRadio("job:old");
    await user.selectOptions(projectScopeSelect(), "project:next");
    await user.click(screen.getByRole("button", { name: "Refresh jobs" }));
    const current = await findJobListRadio("job:current");
    await user.click(current);

    fireEvent.click(stale);

    expect((current as HTMLInputElement).checked).toBe(true);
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
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runJobList }}
      />
    );
    await enterReadyCredential(user);
    await selectProjectScope(user);
    const retained = await findJobListRadio("job:first");
    await user.click(retained);

    await user.click(screen.getByRole("button", { name: "Refresh jobs" }));

    expect(await screen.findByText(
      "Malformed job-list response (200): Job-list response Project did not match the request."
    )).toBeTruthy();
    expect(queryJobListRadio("job:intruder")).toBeNull();
    expect((getJobListRadio("job:first") as HTMLInputElement).checked).toBe(
      true
    );
    expect(screen.queryByRole("button", { name: "Cancel Job" })).toBeNull();
    expect(screen.getByText(
      "Showing details from the last successful refresh. Refresh jobs before acting on them."
    )).toBeTruthy();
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
      <Workspace
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{ runJobList }}
      />
    );
    await enterReadyCredential(user);
    await selectProjectScope(user);

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Malformed job-list response (200): Job-list response Project did not match the request."
    );
    expect(queryJobListRadio("job:intruder")).toBeNull();
  });

  it("retains Jobs and retries the exact failed pagination cursor", async () => {
    const user = userEvent.setup();
    const runJobList = vi
      .fn<() => Promise<JobListResult>>()
      .mockResolvedValueOnce({ status: "success", httpStatus: 200, response: validJobListResponse("project:alpha", [jobItem("job:first")], testJobListCursor("page_two")) })
      .mockResolvedValueOnce({
        status: "problem",
        httpStatus: 503,
        retryAfterMs: 60_000,
        problem: {
          status: 503,
          title: "Job page page_two failed.",
          requestId: "request:page_two"
        },
        problemSource: "problem-json"
      })
      .mockResolvedValueOnce({ status: "success", httpStatus: 200, response: validJobListResponse("project:alpha", [jobItem("job:second")], null) });
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ runJobList }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await screen.findByRole("button", { name: "Load more jobs" }));
    await waitFor(() =>
      expect(screen.getByText("Problem (503): Job page [redacted] failed. Wait at least 60 seconds before retrying.")).toBeTruthy()
    );
    const developerDetails = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    expect(developerDetails.value).not.toContain("page_two");
    expect(developerDetails.value).toContain('"requestId": "request:[redacted]"');
    expect(getJobListRadio("job:first")).toBeTruthy();
    await user.click(getJobListRadio("job:first"));
    expect(screen.getByRole("button", { name: "Cancel Job" })).toBeTruthy();
    await user.click(screen.getByRole("button", {
      name: "Retry loading more jobs"
    }));
    await waitFor(() => expect(screen.getByText("2 jobs.")).toBeTruthy());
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
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ runJobList }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    const selectedJob = await findJobListRadio("job:first");
    await user.click(selectedJob);

    await user.click(screen.getByRole("button", { name: "Refresh jobs" }));

    await waitFor(() => expect(screen.getByText("Network error: Job refresh failed.")).toBeTruthy());
    expect(getJobListRadio("job:first")).toBeTruthy();
    expect((getJobListRadio("job:first") as HTMLInputElement).checked).toBe(
      true
    );
    expect(screen.queryByRole("button", { name: "Cancel Job" })).toBeNull();
  });

  it("keeps a Job detail response admissible after a full refresh fails", async () => {
    const user = userEvent.setup();
    const specification = testJobSpecification("current analysis input");
    const listed = await jobItemWithSpecification("job:first", specification);
    let resolveRefresh!: (result: JobListResult) => void;
    let resolveDetail!: (result: JobReadResult) => void;
    const runJobList = vi
      .fn<() => Promise<JobListResult>>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse("project:alpha", [listed])
      })
      .mockImplementationOnce(() => new Promise((resolve) => {
        resolveRefresh = resolve;
      }));
    const runJobRead = vi.fn(() => new Promise<JobReadResult>((resolve) => {
      resolveDetail = resolve;
    }));
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobRead
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    await waitFor(() => expect(runJobRead).toHaveBeenCalledOnce());

    await user.click(screen.getByRole("button", { name: "Refresh jobs" }));
    await waitFor(() => expect(runJobList).toHaveBeenCalledTimes(2));
    await act(async () => {
      resolveRefresh({
        status: "network-error",
        message: "Job refresh failed."
      });
    });
    expect(screen.getByText("Network error: Job refresh failed.")).toBeTruthy();
    expect(runJobRead).toHaveBeenCalledOnce();

    await act(async () => {
      resolveDetail({
        status: "success",
        httpStatus: 200,
        response: {
          schemaId: JOB_READ_RESPONSE_SCHEMA_ID,
          job: listed,
          specification
        }
      });
    });
    expect((screen.getByLabelText(
      "Selected Job analysis input"
    ) as HTMLTextAreaElement).value).toBe("current analysis input");
  });

  it("rejects a detached description command after Job evidence becomes retained", async () => {
    const user = userEvent.setup();
    const buildSigningMaterial = vi.fn<typeof buildRfc9421SigningMaterial>(
      buildRfc9421SigningMaterial
    );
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
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      buildSigningMaterial,
      runJobList,
      runJobDescriptionUpdate
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    await user.clear(screen.getByLabelText("Job description"));
    await user.type(screen.getByLabelText("Job description"), "New label");
    const detachedSave = screen.getByRole("button", {
      name: "Save description"
    });
    expect((detachedSave as HTMLButtonElement).disabled).toBe(false);

    await user.click(screen.getByRole("button", { name: "Refresh jobs" }));
    await waitFor(() => expect(runJobList).toHaveBeenCalledTimes(2));
    buildSigningMaterial.mockClear();
    (detachedSave as HTMLButtonElement).disabled = false;
    fireEvent.click(detachedSave);

    expect(buildSigningMaterial).not.toHaveBeenCalled();
    expect(runJobDescriptionUpdate).not.toHaveBeenCalled();
    resolveRefresh({ status: "network-error", message: "Refresh failed." });
    await screen.findByText("Network error: Refresh failed.");
  });

  it("keeps description updates available while the Add-user draft is open", async () => {
    const user = userEvent.setup();
    const buildSigningMaterial = vi.fn<typeof buildRfc9421SigningMaterial>(
      buildRfc9421SigningMaterial
    );
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [jobItem("job:first")])
    }));
    const runJobDescriptionUpdate = vi.fn();
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      buildSigningMaterial,
      runJobList,
      runJobDescriptionUpdate
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    await user.clear(screen.getByLabelText("Job description"));
    await user.type(screen.getByLabelText("Job description"), "New label");
    const detachedSave = screen.getByRole("button", {
      name: "Save description"
    });

    await user.click(screen.getByRole("button", { name: "Replace" }));
    expect((detachedSave as HTMLButtonElement).disabled).toBe(false);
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
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ runJobList }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    await user.click(screen.getByRole("button", { name: "Refresh jobs" }));
    await user.click(getJobListRadio("job:second"));

    resolveRefresh({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [jobItem("job:second")])
    });

    await waitFor(() => expect(screen.getByText("1 job.")).toBeTruthy());
    expect((getJobListRadio("job:second") as HTMLInputElement).checked)
      .toBe(true);
  });

  it("cancels the selected Job and does not regress it on a stale refresh", async () => {
    const user = userEvent.setup();
    const listed = jobItem("job:first");
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [
        listed,
        jobItem("job:second")
      ])
    }));
    const runJobCancellation = vi.fn(async (): Promise<JobCancellationResult> => ({
      status: "committed",
      httpStatus: 200,
      response: validJobCancellationResponse("job:first")
    }));
    render(<Workspace
      runtimeConfig={RUNTIME_CONFIG}
      workspacePorts={{ runJobList, runJobCancellation }}
      view={ReportingPanelView}
    />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    expect(screen.getByText(/does not stop a provider process already running/)).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "Replace" }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
    await user.click(screen.getByRole("button", { name: /Confirm cancellation for job:first/ }));

    expect(runJobCancellation).toHaveBeenCalledWith({
      signedRequest: expect.objectContaining({
        method: "PUT",
        url: "https://api.example.test/v1/jobs/job:first/cancellation",
        headers: expect.objectContaining({
          "Signature-Input": expect.stringContaining('"@method" "@authority" "@path" "@query"')
        })
      }),
      expectedApiOrigin: "https://api.example.test",
      expectedJob: listed,
      signal: expect.any(AbortSignal)
    });
    expect((getJobListRadio("job:first") as HTMLInputElement).checked).toBe(
      true
    );
    expect(
      (screen.getByRole("button", { name: "Replace" }) as HTMLButtonElement)
        .disabled
    ).toBe(false);
    await waitFor(() => expect(within(screen.getByTestId("notification-probe"))
      .getByText("Job cancelled.")).toBeTruthy());

    await user.click(screen.getByRole("button", { name: "Refresh jobs" }));
    await waitFor(() => expect(runJobList).toHaveBeenCalledTimes(2));
    const firstRow = getJobListRadio("job:first").closest("label");
    expect(firstRow?.textContent).toContain("Cancelled");
  });

  it("arms deletion on the selected Job and disarms it when selection changes", async () => {
    const user = userEvent.setup();
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [
        jobItem("job:first"),
        jobItem("job:second")
      ])
    }));
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));

    const deleteJob = screen.getByRole("button", { name: "Delete Job" });
    await user.click(deleteJob);

    expect(screen.getByRole("button", { name: "Delete Job?" })).toBe(
      deleteJob
    );
    await user.click(getJobListRadio("job:second"));
    expect(screen.queryByRole("button", { name: "Delete Job?" })).toBeNull();
    expect(screen.getByRole("button", { name: "Delete Job" })).toBeTruthy();
  });

  it("does not delete either Job when selection changes before confirmation runs", async () => {
    const user = userEvent.setup();
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [
        jobItem("job:first"),
        jobItem("job:second")
      ])
    }));
    const runJobDeletion = vi.fn();
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobDeletion
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    await user.click(screen.getByRole("button", { name: "Delete Job" }));
    const confirmDeletion = screen.getByRole("button", { name: "Delete Job?" });
    const secondJob = getJobListRadio("job:second");
    confirmDeletion.addEventListener("click", () => {
      fireEvent.click(secondJob);
    }, { capture: true, once: true });

    await user.click(confirmDeletion);

    expect((secondJob as HTMLInputElement).checked).toBe(true);
    expect(runJobDeletion).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Delete Job" })).toBeTruthy();
  });

  it("deletes the selected Job only on the second activation", async () => {
    const user = userEvent.setup();
    const listed = jobItem("job:first");
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [
        listed,
        jobItem("job:second")
      ])
    }));
    const runJobDeletion = vi.fn(
      async (_request: SignedJobDeletionRequest): Promise<JobDeletionResult> =>
        ({ status: "committed", httpStatus: 204 })
    );
    render(<Workspace
      runtimeConfig={RUNTIME_CONFIG}
      workspacePorts={{ runJobList, runJobDeletion }}
      view={ReportingPanelView}
    />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));

    const deleteJob = screen.getByRole("button", { name: "Delete Job" });
    await user.click(deleteJob);
    expect(runJobDeletion).not.toHaveBeenCalled();
    await user.click(deleteJob);

    await waitFor(() => expect(runJobDeletion).toHaveBeenCalledOnce());
    await waitFor(() => {
      expect(screen.queryByRole("radio", { name: /job:first/ })).toBeNull();
      expect(screen.getByRole("radio", { name: /job:second/ })).toBeTruthy();
      expect(within(screen.getByRole("region", { name: "Selected Job" }))
        .getByText("No job selected.")).toBeTruthy();
    });
    expect(within(screen.getByTestId("notification-probe"))
      .getAllByText("Job deleted.")).toHaveLength(1);
    const developerDetails = (
      screen.getByLabelText("Request and response details") as HTMLTextAreaElement
    ).value;
    expect(developerDetails).toContain('"method": "DELETE"');
    expect(developerDetails).toContain(
      '"url": "https://api.example.test/v1/jobs/[redacted]"'
    );
    expect(developerDetails).toContain('"status": 204');
  });

  it("closes and reopens the selected Job through one reversible control", async () => {
    const user = userEvent.setup();
    const listed = jobItem("job:first");
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [listed])
    }));
    const runJobStateUpdate = vi.fn(
      async (request: SignedJobStateUpdateRequest): Promise<JobStateUpdateResult> => {
        const desiredState = JSON.parse(request.signedRequest.body).state as "open" | "closed";
        return {
          status: "committed",
          httpStatus: 200,
          response: {
            schemaId: JOB_STATE_UPDATE_RESPONSE_SCHEMA_ID,
            job: { ...listed, state: desiredState }
          }
        };
      }
    );
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobStateUpdate
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));

    await user.click(screen.getByRole("button", { name: "Close Job" }));
    await waitFor(() => expect(runJobStateUpdate).toHaveBeenCalledOnce());
    expect(await screen.findByRole("button", { name: "Reopen Job" })).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Selected Job" }))
      .getByText(/Closed/)).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Reopen Job" }));
    await waitFor(() => expect(runJobStateUpdate).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole("button", { name: "Close Job" })).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Selected Job" }))
      .getByText(/Open/)).toBeTruthy();
  });

  it("keeps Job selection locked while a state update owns its context", async () => {
    const user = userEvent.setup();
    const listedJobs = [jobItem("job:first"), jobItem("job:second")];
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", listedJobs)
    }));
    let finishUpdate!: (result: JobStateUpdateResult) => void;
    const runJobStateUpdate = vi.fn(() =>
      new Promise<JobStateUpdateResult>((resolve) => {
        finishUpdate = resolve;
      })
    );
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobStateUpdate
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    const firstJob = await findJobListRadio("job:first");
    await user.click(firstJob);
    const secondJob = getJobListRadio("job:second") as HTMLInputElement;

    await user.click(screen.getByRole("button", { name: "Close Job" }));
    await waitFor(() => expect(runJobStateUpdate).toHaveBeenCalledOnce());
    expect(secondJob.disabled).toBe(true);

    // Deliver an event captured before React committed the disabled projection.
    secondJob.disabled = false;
    fireEvent.click(secondJob);
    await act(async () => finishUpdate({
      status: "unconfirmed",
      cause: "network-error",
      message: "The close outcome is not confirmed."
    }));

    await waitFor(() => {
      expect((getJobListRadio("job:first") as HTMLInputElement).checked)
        .toBe(true);
      expect((getJobListRadio("job:second") as HTMLInputElement).checked)
        .toBe(false);
    });
  });

  it("reads the Job before offering to send an uncertain state update again", async () => {
    const user = userEvent.setup();
    const listed = jobItem("job:first");
    const specification = testJobSpecification("State-update recovery fixture");
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [listed])
    }));
    const jobReadResult: JobReadResult = {
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: JOB_READ_RESPONSE_SCHEMA_ID,
        job: listed,
        specification
      }
    };
    let finishRefresh!: (result: JobReadResult) => void;
    const runJobRead = vi.fn()
      .mockResolvedValueOnce(jobReadResult)
      .mockImplementationOnce(() => new Promise<JobReadResult>((resolve) => {
        finishRefresh = resolve;
      }));
    const runJobStateUpdate = vi
      .fn<(request: SignedJobStateUpdateRequest) => Promise<JobStateUpdateResult>>()
      .mockResolvedValueOnce({
        status: "unconfirmed",
        cause: "network-error",
        message: "The close outcome is not confirmed."
      })
      .mockResolvedValueOnce({
        status: "committed",
        httpStatus: 200,
        response: {
          schemaId: JOB_STATE_UPDATE_RESPONSE_SCHEMA_ID,
          job: { ...listed, state: "closed" }
        }
      });
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobRead,
      runJobStateUpdate
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    await screen.findByDisplayValue("State-update recovery fixture");
    expect(runJobRead).toHaveBeenCalledOnce();
    runJobRead.mockClear();

    await user.click(screen.getByRole("button", { name: "Close Job" }));
    const selectedJob = screen.getByRole("region", { name: "Selected Job" });
    expect((await within(selectedJob).findByRole("alert")).textContent)
      .toBe("The close outcome is not confirmed.");
    expect(screen.queryByRole("button", { name: "Close Job" })).toBeNull();
    expect(runJobStateUpdate).toHaveBeenCalledOnce();

    await user.click(screen.getByRole("button", { name: "Refresh Job" }));
    await waitFor(() => expect(runJobRead).toHaveBeenCalledOnce());
    finishRefresh(jobReadResult);
    expect(await screen.findByRole("button", { name: "Close Job" }))
      .toBeTruthy();
    expect(runJobStateUpdate).toHaveBeenCalledOnce();

    await user.click(screen.getByRole("button", { name: "Close Job" }));
    await waitFor(() => expect(runJobStateUpdate).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole("button", { name: "Reopen Job" }))
      .toBeTruthy();
  });

  it("keeps a committed deletion authoritative over a late Jobs refresh", async () => {
    const user = userEvent.setup();
    const listedJobs = [jobItem("job:first"), jobItem("job:second")];
    let refreshSignal: AbortSignal | undefined;
    let finishRefresh!: (result: JobListResult) => void;
    let finishDeletion!: (result: JobDeletionResult) => void;
    const runJobList = vi.fn()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse("project:alpha", listedJobs)
      } satisfies JobListResult)
      .mockImplementationOnce((request: SignedJobListRequest) => {
        refreshSignal = request.signal;
        return new Promise<JobListResult>((resolve) => {
          finishRefresh = resolve;
        });
      });
    const runJobDeletion = vi.fn(() => new Promise<JobDeletionResult>((resolve) => {
      finishDeletion = resolve;
    }));
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobDeletion
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    await user.click(screen.getByRole("button", { name: "Delete Job" }));
    await user.click(screen.getByRole("button", { name: "Delete Job?" }));
    await waitFor(() => expect(runJobDeletion).toHaveBeenCalledOnce());
    await user.click(screen.getByRole("button", { name: "Refresh jobs" }));
    await waitFor(() => expect(refreshSignal).toBeDefined());

    await act(async () => {
      finishDeletion({ status: "committed", httpStatus: 204 });
      await Promise.resolve();
    });

    await waitFor(() => expect(refreshSignal?.aborted).toBe(true));
    await waitFor(() => {
      expect(screen.queryByRole("radio", { name: /job:first/ })).toBeNull();
      expect(screen.getByRole("radio", { name: /job:second/ })).toBeTruthy();
    });

    await act(async () => {
      finishRefresh({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse("project:alpha", listedJobs)
      });
      await Promise.resolve();
    });
    expect(screen.queryByRole("radio", { name: /job:first/ })).toBeNull();
    expect(screen.getByRole("radio", { name: /job:second/ })).toBeTruthy();
  });

  it("keeps the Job selected until an unconfirmed deletion retry commits", async () => {
    const user = userEvent.setup();
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [jobItem("job:first")])
    }));
    const runJobDeletion = vi.fn()
      .mockResolvedValueOnce({
        status: "unconfirmed",
        cause: "timeout",
        message: "Deletion of job:first has an unknown outcome."
      } satisfies JobDeletionResult)
      .mockResolvedValueOnce({
        status: "committed",
        httpStatus: 204
      } satisfies JobDeletionResult);
    render(<Workspace
      runtimeConfig={RUNTIME_CONFIG}
      workspacePorts={{ runJobList, runJobDeletion }}
      view={ReportingPanelView}
    />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));

    await user.click(screen.getByRole("button", { name: "Delete Job" }));
    await user.click(screen.getByRole("button", { name: "Delete Job?" }));

    const deletionPanel = await screen.findByRole("region", {
      name: "Job deletion"
    });
    expect(within(deletionPanel).getByRole("alert").textContent).toContain(
      "Deletion of [redacted] has an unknown outcome."
    );
    expect(screen.getByTestId("notification-probe").children).toHaveLength(0);
    const unconfirmedEvidence = (
      screen.getByLabelText("Request and response details") as HTMLTextAreaElement
    ).value;
    expect(unconfirmedEvidence).not.toContain("job:first");
    expect((getJobListRadio("job:first") as HTMLInputElement).checked).toBe(true);
    await user.click(screen.getByRole("button", { name: "Retry same deletion" }));

    await waitFor(() => expect(runJobDeletion).toHaveBeenCalledTimes(2));
    await waitFor(() => {
      expect(screen.queryByRole("radio", { name: /job:first/ })).toBeNull();
      expect(within(screen.getByRole("region", { name: "Selected Job" }))
        .getByText("No job selected.")).toBeTruthy();
    });
    expect(screen.getByTestId("notification-probe").children).toHaveLength(1);
  });

  it("keeps a stopped deletion authoritative over its late response", async () => {
    const user = userEvent.setup();
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [jobItem("job:first")])
    }));
    let settleFirst!: (result: JobDeletionResult) => void;
    const runJobDeletion = vi.fn()
      .mockImplementationOnce(() => {
        return new Promise<JobDeletionResult>((resolve) => {
          settleFirst = resolve;
        });
      })
      .mockResolvedValueOnce({
        status: "committed",
        httpStatus: 204
      } satisfies JobDeletionResult);
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobDeletion
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));

    await user.click(screen.getByRole("button", { name: "Delete Job" }));
    await user.click(screen.getByRole("button", { name: "Delete Job?" }));
    await user.click(await screen.findByRole("button", { name: "Stop waiting" }));

    const deletionPanel = screen.getByRole("region", { name: "Job deletion" });
    expect(within(deletionPanel).getByRole("alert").textContent).toContain(
      "Stopped waiting"
    );
    const stoppedEvidence = (
      screen.getByLabelText("Request and response details") as HTMLTextAreaElement
    ).value;
    expect((getJobListRadio("job:first") as HTMLInputElement).checked).toBe(true);
    await act(async () => {
      settleFirst({ status: "committed", httpStatus: 204 });
      await Promise.resolve();
    });
    expect((getJobListRadio("job:first") as HTMLInputElement).checked).toBe(true);
    expect((
      screen.getByLabelText("Request and response details") as HTMLTextAreaElement
    ).value).toBe(stoppedEvidence);

    await user.click(screen.getByRole("button", { name: "Retry same deletion" }));
    await waitFor(() => expect(runJobDeletion).toHaveBeenCalledTimes(2));
    await waitFor(() => {
      expect(screen.queryByRole("radio", { name: /job:first/ })).toBeNull();
      expect(within(screen.getByRole("region", { name: "Selected Job" }))
        .getByText("No job selected.")).toBeTruthy();
    });
  });

  it("keeps a definitively rejected deletion available for a new armed attempt", async () => {
    const user = userEvent.setup();
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [
        jobItem("job:first"),
        jobItem("job:second")
      ])
    }));
    const runJobDeletion = vi.fn(async (): Promise<JobDeletionResult> => ({
      status: "rejected",
      cause: "denied",
      httpStatus: 403,
      problem: {
        status: 403,
        title: "Forbidden job:first",
        detail: "Deletion of job:first is denied."
      },
      problemSource: "problem-json"
    }));
    render(<Workspace
      runtimeConfig={RUNTIME_CONFIG}
      workspacePorts={{ runJobList, runJobDeletion }}
      view={ReportingPanelView}
    />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));

    await user.click(screen.getByRole("button", { name: "Delete Job" }));
    await user.click(screen.getByRole("button", { name: "Delete Job?" }));

    const notificationProbe = screen.getByTestId("notification-probe");
    await waitFor(() => expect(notificationProbe.children).toHaveLength(1));
    const deletionFailure = notificationProbe.firstElementChild as HTMLElement;
    expect(deletionFailure.dataset.tone).toBe("error");
    expect((
      screen.getByLabelText("Request and response details") as HTMLTextAreaElement
    ).value).not.toContain("job:first");
    expect((getJobListRadio("job:first") as HTMLInputElement).checked).toBe(true);
    expect(screen.getByRole("button", { name: "Delete Job" })).toBeTruthy();
    expect(runJobDeletion).toHaveBeenCalledOnce();

    await user.click(getJobListRadio("job:second"));
    expect(notificationProbe.children).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Delete Job" })).toBeTruthy();
  });

  it("cancels deletion preparation without sending or inventing uncertainty", async () => {
    const user = userEvent.setup();
    let finishSigning!: () => void;
    const signingMayFinish = new Promise<void>((resolve) => {
      finishSigning = resolve;
    });
    const signSigningMaterial = vi.fn<typeof signRfc9421SigningMaterial>(
      signRfc9421SigningMaterial
    );
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [jobItem("job:first")])
    }));
    const runJobDeletion = vi.fn(async (): Promise<JobDeletionResult> => ({
      status: "committed",
      httpStatus: 204
    }));
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      signSigningMaterial,
      runJobList,
      runJobDeletion
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    signSigningMaterial.mockImplementationOnce(async (credential, material) => {
      await signingMayFinish;
      return signRfc9421SigningMaterial(credential, material);
    });

    await user.click(screen.getByRole("button", { name: "Delete Job" }));
    await user.click(screen.getByRole("button", { name: "Delete Job?" }));
    expect(await screen.findByText("Preparing Job deletion.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Cancel preparation" }));

    expect(runJobDeletion).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Retry same deletion" })).toBeNull();
    expect(screen.getByRole("button", { name: "Delete Job" })).toBeTruthy();
    expect((getJobListRadio("job:first") as HTMLInputElement).checked).toBe(true);

    await act(async () => {
      finishSigning();
      await signingMayFinish;
    });
    expect(runJobDeletion).not.toHaveBeenCalled();
    expect((
      screen.getByLabelText("Request and response details") as HTMLTextAreaElement
    ).value).not.toContain('"method": "DELETE"');

    await user.click(screen.getByRole("button", { name: "Delete Job" }));
    await user.click(screen.getByRole("button", { name: "Delete Job?" }));
    await waitFor(() => expect(runJobDeletion).toHaveBeenCalledOnce());
    await waitFor(() => {
      expect(screen.queryByRole("radio", { name: /job:first/ })).toBeNull();
    });
  });

  it("shows deletion signing failure as not sent and allows a new armed attempt", async () => {
    const user = userEvent.setup();
    const signSigningMaterial = vi.fn<typeof signRfc9421SigningMaterial>(
      signRfc9421SigningMaterial
    );
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [jobItem("job:first")])
    }));
    const runJobDeletion = vi.fn();
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      signSigningMaterial,
      runJobList,
      runJobDeletion
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    signSigningMaterial.mockRejectedValueOnce(
      new Error("private deletion signing failure")
    );

    await user.click(screen.getByRole("button", { name: "Delete Job" }));
    await user.click(screen.getByRole("button", { name: "Delete Job?" }));

    const deletionPanel = await screen.findByRole("region", {
      name: "Job deletion"
    });
    expect(within(deletionPanel).queryByRole("alert")).toBeNull();
    expect(await findNotification(/Job deletion could not be signed/)).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Delete Job" }));
    expect(runJobDeletion).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Delete Job" })).toBeTruthy();
    expect((
      screen.getByLabelText("Request and response details") as HTMLTextAreaElement
    ).value).not.toContain('"method": "DELETE"');
    expect(document.body.textContent).not.toContain(
      "private deletion signing failure"
    );
  });

  it("ignores a signing failure after Jobs removes the deletion candidate", async () => {
    const user = userEvent.setup();
    let rejectSigning!: (reason: unknown) => void;
    const signingFailsLater = new Promise<never>((_resolve, reject) => {
      rejectSigning = reject;
    });
    const signSigningMaterial = vi.fn<typeof signRfc9421SigningMaterial>(
      signRfc9421SigningMaterial
    );
    const runJobList = vi.fn()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse("project:alpha", [jobItem("job:first")])
      } satisfies JobListResult)
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse("project:alpha", [])
      } satisfies JobListResult);
    const runJobDeletion = vi.fn();
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      signSigningMaterial,
      runJobList,
      runJobDeletion
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    signSigningMaterial.mockImplementationOnce(() => signingFailsLater);

    await user.click(screen.getByRole("button", { name: "Delete Job" }));
    await user.click(screen.getByRole("button", { name: "Delete Job?" }));
    expect(await screen.findByText("Preparing Job deletion.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Refresh jobs" }));
    await waitFor(() => {
      expect(screen.queryByRole("radio", { name: /job:first/ })).toBeNull();
    });

    await act(async () => {
      rejectSigning(new Error("private stale signing failure"));
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(screen.queryByText("Preparing Job deletion.")).toBeNull();
    });
    expect(runJobDeletion).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain(
      "Job deletion could not be signed."
    );
    expect((
      screen.getByLabelText("Request and response details") as HTMLTextAreaElement
    ).value).not.toContain('"method": "DELETE"');
  });

  it("leaves deletion preparation when a Jobs refresh removes its exact Job", async () => {
    const user = userEvent.setup();
    let finishSigning!: () => void;
    const signingMayFinish = new Promise<void>((resolve) => {
      finishSigning = resolve;
    });
    const signSigningMaterial = vi.fn<typeof signRfc9421SigningMaterial>(
      signRfc9421SigningMaterial
    );
    const runJobList = vi.fn()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse("project:alpha", [jobItem("job:first")])
      } satisfies JobListResult)
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse("project:alpha", [])
      } satisfies JobListResult);
    const runJobDeletion = vi.fn();
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      signSigningMaterial,
      runJobList,
      runJobDeletion
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    signSigningMaterial.mockImplementationOnce(async (credential, material) => {
      await signingMayFinish;
      return signRfc9421SigningMaterial(credential, material);
    });

    await user.click(screen.getByRole("button", { name: "Delete Job" }));
    await user.click(screen.getByRole("button", { name: "Delete Job?" }));
    expect(await screen.findByText("Preparing Job deletion.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Refresh jobs" }));
    await waitFor(() => {
      expect(runJobList).toHaveBeenCalledTimes(2);
      expect(screen.queryByRole("radio", { name: /job:first/ })).toBeNull();
    });

    await act(async () => {
      finishSigning();
      await signingMayFinish;
    });
    await waitFor(() => {
      expect(screen.queryByText("Preparing Job deletion.")).toBeNull();
    });
    expect(runJobDeletion).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Retry same deletion" })).toBeNull();
  });

  it("shows runner failure as unconfirmed without exposing the exception", async () => {
    const user = userEvent.setup();
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [jobItem("job:first")])
    }));
    const runJobDeletion = vi.fn(async (): Promise<JobDeletionResult> => {
      throw new Error("private deletion exception");
    });
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobDeletion
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));

    await user.click(screen.getByRole("button", { name: "Delete Job" }));
    await user.click(screen.getByRole("button", { name: "Delete Job?" }));

    await waitFor(() => expect(runJobDeletion).toHaveBeenCalledOnce());
    const deletionPanel = await screen.findByRole("region", {
      name: "Job deletion"
    });
    expect(within(deletionPanel).getByRole("alert").textContent).toContain(
      "no outcome was received"
    );
    expect(screen.getByRole("button", { name: "Retry same deletion" })).toBeTruthy();
    expect((getJobListRadio("job:first") as HTMLInputElement).checked).toBe(true);
    expect(document.body.textContent).not.toContain("private deletion exception");
  });

  it("rejects Cancel when selection changes before its handler", async () => {
    const user = userEvent.setup();
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [
        jobItem("job:first"),
        jobItem("job:second")
      ])
    }));
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    const cancel = screen.getByRole("button", { name: "Cancel Job" });
    const secondJob = getJobListRadio("job:second");
    cancel.addEventListener("click", () => {
      fireEvent.click(secondJob);
    }, { capture: true, once: true });

    await user.click(cancel);
    expect((secondJob as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByRole("button", {
      name: /Confirm cancellation for job:first/
    })).toBeNull();
  });

  it("locks Project scope and rejects duplicate cancellation confirmation commands", async () => {
    const user = userEvent.setup();
    const buildSigningMaterial = vi.fn<typeof buildRfc9421SigningMaterial>(
      buildRfc9421SigningMaterial
    );
    const signSigningMaterial = vi.fn<typeof signRfc9421SigningMaterial>(
      signRfc9421SigningMaterial
    );
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [jobItem("job:first")])
    }));
    const runJobCancellation = vi.fn(
      () => new Promise<JobCancellationResult>(() => {})
    );
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      buildSigningMaterial,
      runJobList,
      runJobCancellation,
      signSigningMaterial
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    expect(projectScopeSelect().disabled).toBe(true);
    const confirm = screen.getByRole("button", {
      name: /Confirm cancellation for job:first/
    });
    signSigningMaterial.mockImplementation(async (credential, material) => {
      if (material.method !== "PUT") {
        return signRfc9421SigningMaterial(credential, material);
      }
      return new Promise<never>(() => {});
    });
    await user.click(confirm);
    await screen.findByText("Preparing cancellation for job:first.");
    await waitFor(() => expect(
      buildSigningMaterial.mock.calls.some(([input]) => input.method === "PUT")
    ).toBe(true));
    buildSigningMaterial.mockClear();
    fireEvent.click(confirm);
    expect(buildSigningMaterial).not.toHaveBeenCalled();
    expect(runJobCancellation).not.toHaveBeenCalled();
    expect(signSigningMaterial.mock.calls.filter(
      ([, material]) => material.method === "PUT"
    )).toHaveLength(1);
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
        httpStatus: 200,
        response: validJobCancellationResponse("job:first")
      };
    });
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobCancellation
    }} />);

    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", {
      name: /Confirm cancellation for job:first/
    }));

    await waitFor(() => expect(runJobCancellation).toHaveBeenCalledOnce());
    expect(handoffWasGuarded).toBe(true);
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
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobCancellation
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    const confirm = screen.getByRole("button", {
      name: /Confirm cancellation for job:first/
    }) as HTMLButtonElement;

    await user.click(screen.getByRole("button", { name: "Refresh jobs" }));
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

    await waitFor(() => expect(screen.getByText("1 job.")).toBeTruthy());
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
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobCancellation
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", { name: /Confirm cancellation for job:first/ }));
    await waitFor(() => expect(runJobCancellation).toHaveBeenCalledOnce());
    const refreshJobs = screen.getByRole("button", { name: "Refresh jobs" });
    await user.click(refreshJobs);
    const competingFocus = document.createElement("button");
    document.body.append(competingFocus);
    competingFocus.focus();
    competingFocus.remove();
    expect(document.activeElement).toBe(document.body);
    expect(screen.getByText(/Refreshing jobs/)).toBeTruthy();

    resolveCancellation({
      status: "committed",
      httpStatus: 200,
      response: validJobCancellationResponse("job:first")
    });

    expect(screen.queryByRole("button", { name: "Retry same cancellation" })).toBeNull();
    expect(document.activeElement).toBe(document.body);
    await user.click(getJobListRadio("job:second"));
    expect(screen.queryByRole("button", { name: "Cancel Job" })).toBeNull();

    resolveRefresh({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [listed, other])
    });
    await waitFor(() => expect(runJobList).toHaveBeenCalledTimes(2));
    expect(getJobListRadio("job:first")).toBeTruthy();
  });

  it("preserves an interrupted Job-page retry after cancellation commits", async () => {
    const user = userEvent.setup();
    let resolveContinuation!: (result: JobListResult) => void;
    let resolveCancellation!: (result: JobCancellationResult) => void;
    const listed = jobItem("job:first");
    const runJobList = vi
      .fn<(request: SignedJobListRequest) => Promise<JobListResult>>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse(
          "project:alpha",
          [listed],
          testJobListCursor("page_two")
        )
      })
      .mockImplementationOnce((_request) => {
        return new Promise((resolve) => { resolveContinuation = resolve; });
      })
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse(
          "project:alpha",
          [jobItem("job:second")],
          null
        )
      });
    const runJobCancellation = vi.fn(
      () => new Promise<JobCancellationResult>((resolve) => {
        resolveCancellation = resolve;
      })
    );
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobCancellation
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", {
      name: /Confirm cancellation for job:first/
    }));
    await waitFor(() => expect(runJobCancellation).toHaveBeenCalledOnce());
    await user.click(screen.getByRole("button", { name: "Load more jobs" }));
    await waitFor(() => expect(runJobList).toHaveBeenCalledTimes(2));

    resolveCancellation({
      status: "committed",
      httpStatus: 200,
      response: validJobCancellationResponse("job:first")
    });

    expect(queryJobListRadio("job:stale")).toBeNull();
    expect(await screen.findByRole("button", {
      name: "Retry loading more jobs"
    })).toBeTruthy();

    await act(async () => {
      resolveContinuation({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse(
          "project:alpha",
          [listed, jobItem("job:stale")],
          null
        )
      });
    });
    expect(screen.getByRole("button", { name: "Retry loading more jobs" }))
      .toBeTruthy();
    expect(queryJobListRadio("job:stale")).toBeNull();

    await user.click(screen.getByRole("button", {
      name: "Retry loading more jobs"
    }));
    await waitFor(() => expect(runJobList).toHaveBeenCalledTimes(3));
    expect(screen.queryByRole("button", { name: "Retry loading more jobs" })).toBeNull();
  });

  it("keeps cancellation retry available while the Add-user draft is open", async () => {
    const user = userEvent.setup();
    const buildSigningMaterial = vi.fn<typeof buildRfc9421SigningMaterial>(
      buildRfc9421SigningMaterial
    );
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
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      buildSigningMaterial,
      runJobList,
      runJobCancellation
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", {
      name: /Confirm cancellation for job:first/
    }));
    const retry = await screen.findByRole("button", {
      name: "Retry same cancellation"
    }) as HTMLButtonElement;

    await user.click(screen.getByRole("button", { name: "Replace" }));
    expect(retry.disabled).toBe(false);
    buildSigningMaterial.mockClear();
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
        response: validJobCancellationResponse("job:first")
      });
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobCancellation
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", { name: /Confirm cancellation for job:first/ }));
    await user.click(await screen.findByRole("button", { name: "Retry same cancellation" }));

    await waitFor(() => expect(runJobCancellation).toHaveBeenCalledTimes(2));
    const firstSignatureInput = runJobCancellation.mock.calls[0]![0]
      .signedRequest.headers["Signature-Input"];
    const secondSignatureInput = runJobCancellation.mock.calls[1]![0]
      .signedRequest.headers["Signature-Input"];
    expect(firstSignatureInput).not.toBe(secondSignatureInput);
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
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      signSigningMaterial,
      runJobList,
      runJobCancellation
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", { name: /Confirm cancellation for job:first/ }));
    await user.click(await screen.findByRole("button", { name: "Retry same cancellation" }));

    await waitFor(() => {
      expect(screen.getByText(/earlier cancellation remains unconfirmed/)).toBeTruthy();
    });
    expect(runJobCancellation).toHaveBeenCalledOnce();
    expect(
      (screen.getByLabelText(
        "Request and response details"
      ) as HTMLTextAreaElement).value
    ).toContain('"cause": "network-error"');
    expect((screen.getByRole("button", { name: "Replace" }) as HTMLButtonElement).disabled)
      .toBe(false);

    await user.click(screen.getByRole("button", { name: "Pause cancellation recovery" }));
    expect(screen.getByText(/Automatic recovery is paused/)).toBeTruthy();
    expect(runJobCancellation).toHaveBeenCalledOnce();
    expect((screen.getByRole("button", { name: "Replace" }) as HTMLButtonElement).disabled)
      .toBe(false);
    expect(screen.queryByRole("button", { name: "Cancel Job" })).toBeNull();
    await user.click(getJobListRadio("job:second"));
    expect(screen.queryByRole("button", { name: "Cancel Job" })).toBeNull();
    expect(screen.getByRole("button", {
      name: "Discard cancellation recovery"
    })).toBeTruthy();
    await user.click(getJobListRadio("job:first"));
    expect(screen.queryByRole("button", { name: "Cancel Job" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Resume cancellation recovery" }));
    expect(screen.getByRole("button", { name: "Retry same cancellation" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Pause cancellation recovery" }));
    await user.click(screen.getByRole("button", { name: "Refresh jobs" }));
    await waitFor(() => expect(runJobList).toHaveBeenCalledTimes(2));
    await user.click(getJobListRadio("job:second"));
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
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobCancellation
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", {
      name: /Confirm cancellation for job:first/
    }));
    await user.click(await screen.findByRole("button", {
      name: "Pause cancellation recovery"
    }));

    await user.click(getJobListRadio("job:second"));
    expect(screen.queryByRole("button", { name: "Cancel Job" })).toBeNull();
    const lifecycle = screen.getByRole("region", {
      name: "Selected Job actions"
    });
    const activity = screen.getByRole("region", {
      name: "Cancellation attempt"
    });
    expect(lifecycle.textContent).toContain(
      "Resolve the cancellation for job:first below before cancelling this Job."
    );
    expect(within(lifecycle).queryByRole("button", {
      name: "Resume cancellation recovery"
    })).toBeNull();
    expect(within(activity).getByRole("button", {
      name: "Resume cancellation recovery"
    })).toBeTruthy();
    await user.click(within(activity).getByRole("button", {
      name: "Discard cancellation recovery"
    }));
    const cancelSelectedJob = within(lifecycle).getByRole("button", {
      name: "Cancel Job"
    });
    expect(document.activeElement).toBe(cancelSelectedJob);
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
      <Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
        runJobList,
        runJobCancellation
      }} />
    );
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", {
      name: /Confirm cancellation for job:first/
    }));
    await user.click(await screen.findByRole("button", {
      name: "Pause cancellation recovery"
    }));
    await user.click(getJobListRadio("job:second"));

    rerender(
      <Workspace
        runtimeConfig={{ nmrApiOrigin: "https://next-api.example.test" }}
        workspacePorts={{ runJobList, runJobCancellation }}
      />
    );

    const resume = await screen.findByRole("button", {
      name: "Resume cancellation recovery"
    }) as HTMLButtonElement;
    expect(resume.disabled).toBe(true);
    const restoredOutcome = screen.getByText(
      /Automatic recovery is paused/
    ).closest('[tabindex="-1"]');
    expect(restoredOutcome).not.toBeNull();
  });

  it("records stopped waiting when an origin change aborts a cancellation handoff", async () => {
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
      <Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={ports} />
    );
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", {
      name: /Confirm cancellation for job:first/
    }));
    await waitFor(() => expect(runJobCancellation).toHaveBeenCalledOnce());

    rerender(
      <Workspace
        runtimeConfig={{ nmrApiOrigin: "https://next-api.example.test" }}
        workspacePorts={ports}
      />
    );
    await user.click(screen.getByRole("button", {
      name: "Verify API authentication"
    }));
    await waitFor(() => expect(runAuthenticationVerification).toHaveBeenCalledOnce());

    expect(developerRequestSnapshot("job-cancellation").outcome)
      .toMatchObject({ cause: "stopped-waiting" });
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
      httpStatus: 200,
      response: validJobCancellationResponse("job:first")
    }));
    const { rerender } = render(
      <Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
        runJobList,
        runJobCancellation
      }} />
    );
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", {
      name: /Confirm cancellation for job:first/
    }));
    const oldReceipt = await screen.findByRole("region", { name: "Cancellation attempt" });

    rerender(
      <Workspace
        runtimeConfig={{ nmrApiOrigin: "https://next-api.example.test" }}
        workspacePorts={{ runJobList, runJobCancellation }}
      />
    );

    expect(screen.queryByRole("region", {
      name: "Selected Job actions"
    })).toBeNull();
    expect(within(screen.getByRole("region", {
      name: "Selected Job"
    })).getByText("No job selected.")).toBeTruthy();
    expect(screen.queryByRole("region", {
      name: "Cancellation attempt"
    })).toBeNull();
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
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobCancellation
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", {
      name: /Confirm cancellation for job:first/
    }));
    await user.click(await screen.findByRole("button", {
      name: "Pause cancellation recovery"
    }));
    await user.click(getJobListRadio("job:second"));

    await user.click(screen.getByRole("button", { name: "Refresh jobs" }));
    const competingFocus = document.createElement("button");
    document.body.append(competingFocus);
    competingFocus.focus();
    competingFocus.remove();
    expect(document.activeElement).toBe(document.body);

    expect(await screen.findByRole("button", {
      name: "Resume cancellation recovery"
    })).toBeTruthy();
    expect(screen.getByText(/Automatic recovery is paused/)).toBeTruthy();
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
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobCancellation
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", {
      name: /Confirm cancellation for job:first/
    }));
    await user.click(await screen.findByRole("button", {
      name: "Pause cancellation recovery"
    }));
    await user.click(getJobListRadio("job:second"));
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
      name: "Resume cancellation recovery"
    })).toBeNull();
    expect(
      (screen.getByLabelText("Request and response details") as HTMLTextAreaElement).value
    ).not.toContain('"cause": "network-error"');
  });

  it("resolves recovery when tracking stops during a pending Job refresh", async () => {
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
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobCancellation
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", {
      name: /Confirm cancellation for job:first/
    }));
    await screen.findByRole("button", { name: "Retry same cancellation" });

    await user.click(screen.getByRole("button", { name: "Refresh jobs" }));
    await user.click(screen.getByRole("button", {
      name: "Pause cancellation recovery"
    }));
    resolveRefresh({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [
        { ...jobItem("job:first"), state: "cancelled" }
      ])
    });

    await waitFor(() => expect(screen.queryByRole("button", {
      name: "Resume cancellation recovery"
    })).toBeNull());
  });

  it("accepts a current cancelled observation without fabricating a cancellation receipt", async () => {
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
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobCancellation
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", {
      name: /Confirm cancellation for job:first/
    }));
    await screen.findByRole("button", { name: "Retry same cancellation" });

    await user.click(screen.getByRole("button", { name: "Refresh jobs" }));
    resolveRefresh({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [
        { ...jobItem("job:first"), state: "cancelled" }
      ])
    });

    const activity = screen.getByRole("region", { name: "Cancellation attempt" });
    expect(await within(activity).findByRole("button", {
      name: "Accept observed cancellation"
    })).toBeTruthy();
    expect(within(activity).getByText(
      /clears the saved retry attempt. The Job remains cancelled/
    )).toBeTruthy();
    await user.click(within(activity).getByRole("button", {
      name: "Accept observed cancellation"
    }));
    await waitFor(() => expect(screen.queryByRole("button", {
      name: "Retry same cancellation"
    })).toBeNull());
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
      <Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
        runJobList,
        runJobCancellation
      }} />
    );
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", {
      name: /Confirm cancellation for job:first/
    }));
    await screen.findByRole("button", { name: "Retry same cancellation" });
    rerender(
      <Workspace
        runtimeConfig={{ nmrApiOrigin: "https://other-api.example.test" }}
        workspacePorts={{ runJobList, runJobCancellation }}
      />
    );
    await selectProjectScope(user);
    await screen.findByRole("button", { name: "Refresh jobs" });
    expect(screen.getByRole("button", { name: "Retry same cancellation" })).toBeTruthy();
    expect(screen.queryByRole("button", {
      name: "Accept observed cancellation"
    })).toBeNull();

    rerender(
      <Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
        runJobList,
        runJobCancellation
      }} />
    );
    expect(screen.getByRole("button", {
      name: "Retry same cancellation"
    })).toBeTruthy();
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
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobCancellation
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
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
    const importClientSigningJson = vi.fn(async (
      jsonText: ByteBoundedClientSigningDocumentText
    ) => {
      importCount += 1;
      return importClientSigningJsonImpl(importCount === 2
        ? clientSigningJson({
            credential_ref: "credential:user:key:v1:2b1e446cfd4076790aac2fa2686d16d2954f6de011ee03f5e65fb3ea6c7b0811",
            principal_ref: "principal:user:run-user"
          })
        : jsonText);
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
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      importClientSigningJson,
      runJobList,
      runJobCancellation
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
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
      name: "Resume cancellation recovery"
    })).toBeNull();
    expect((
      screen.getByLabelText("Request and response details") as HTMLTextAreaElement
    ).value).toBe(evidenceBeforeReplacement);
    const blockedRetry = screen.getByRole("button", {
      name: "Retry same cancellation"
    }) as HTMLButtonElement;
    expect(blockedRetry.disabled).toBe(true);
    expect(screen.getByText(/signed as/).textContent).toContain(
      "principal:user:test-user"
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
      request.expectedJob.jobRef
    )).toEqual([TEST_JOB_REFS.first, TEST_JOB_REFS.first]);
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
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobCancellation
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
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
    expect(developerRequestSnapshots()).toContainEqual(expect.objectContaining({
      owner: "job-cancellation",
      outcome: expect.objectContaining({ cause: "network-error" })
    }));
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
      <Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={ports} />
    );
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", {
      name: /Confirm cancellation for job:first/
    }));
    await user.click(await screen.findByRole("button", {
      name: "Retry same cancellation"
    }));
    await waitFor(() => expect(runJobCancellation).toHaveBeenCalledTimes(2));

    rerender(
      <Workspace
        runtimeConfig={{ nmrApiOrigin: "https://next-api.example.test" }}
        workspacePorts={ports}
      />
    );
    await user.click(screen.getByRole("button", {
      name: "Verify API authentication"
    }));
    await waitFor(() => expect(runAuthenticationVerification).toHaveBeenCalledOnce());

    expect(developerRequestSnapshots()).toEqual(expect.arrayContaining([
      expect.objectContaining({
        owner: "job-cancellation",
        outcome: expect.objectContaining({ cause: "network-error" })
      }),
      expect.objectContaining({
        owner: "job-cancellation",
        outcome: expect.objectContaining({ cause: "stopped-waiting" })
      })
    ]));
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
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobCancellation
    }} />);

    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", {
      name: /Confirm cancellation for job:first/
    }));
    await user.click(await screen.findByRole("button", {
      name: "Retry same cancellation"
    }));
    await waitFor(() => expect(runJobCancellation).toHaveBeenCalledTimes(2));
    await user.click(screen.getByRole("button", { name: "Refresh jobs" }));
    await waitFor(() => expect(runJobList).toHaveBeenCalledTimes(2));
    await user.click(screen.getByRole("button", { name: "Stop waiting" }));

    expect(developerRequestSnapshots()).toEqual(expect.arrayContaining([
      expect.objectContaining({
        owner: "job-cancellation",
        outcome: expect.objectContaining({ cause: "network-error" })
      }),
      expect.objectContaining({
        owner: "job-cancellation",
        outcome: expect.objectContaining({ cause: "stopped-waiting" })
      })
    ]));
    const jobListDetails = JSON.stringify(developerRequestSnapshot("job-list"));
    expect(jobListDetails).toContain("/v1/jobs?");
    expect(jobListDetails).not.toContain('"cause":"stopped-waiting"');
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
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      signSigningMaterial,
      runJobList,
      runJobCancellation
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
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
        <Workspace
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
    await user.click(await findJobListRadio("job:first"));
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

  it("hands off captured cancellation while navigation and refresh continue", async () => {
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
        response: validJobListResponse("project:alpha", [
          jobItem("job:first"),
          jobItem("job:second")
        ])
      })
      .mockImplementationOnce(() => new Promise(() => {}));
    const runJobCancellation = vi.fn(
      () => new Promise<JobCancellationResult>(() => {})
    );
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      signSigningMaterial,
      runJobList,
      runJobCancellation
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", {
      name: /Confirm cancellation for job:first/
    }));
    await screen.findByRole("button", { name: "Cancel preparation" });

    await user.click(getJobListRadio("job:second"));
    await user.click(screen.getByRole("button", { name: "Refresh jobs" }));
    await act(async () => {
      releaseCancellationSigning();
      await Promise.resolve();
    });

    await waitFor(() => expect(runJobCancellation).toHaveBeenCalledOnce());
    expect(runJobCancellation).toHaveBeenCalledWith(expect.objectContaining({
      signedRequest: expect.objectContaining({
        url: "https://api.example.test/v1/jobs/job:first/cancellation"
      })
    }));
    expect(screen.getByRole("button", { name: "Stop waiting" })).toBeTruthy();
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
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobCancellation
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", { name: /Confirm cancellation for job:first/ }));
    await user.click(await screen.findByRole("button", { name: "Stop waiting" }));

    expect(cancellationSignal?.aborted).toBe(true);
    expect(screen.getByText(/Job may already be cancelled/)).toBeTruthy();
    const retry = screen.getByRole("button", { name: "Retry same cancellation" });
    expect(retry).toBeTruthy();
    expect(document.activeElement).toBe(retry);
  });

  it("disarms confirmation when selection changes before its handler", async () => {
    const user = userEvent.setup();
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [
        jobItem("job:first"),
        jobItem("job:second")
      ])
    }));
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ runJobList }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    const confirm = screen.getByRole("button", {
      name: /Confirm cancellation for job:first/
    });
    const secondJob = getJobListRadio("job:second");
    confirm.addEventListener("click", () => {
      fireEvent.click(secondJob);
    }, { capture: true, once: true });
    await user.click(confirm);

    expect((secondJob as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByRole("button", { name: /Confirm cancellation for job:first/ })).toBeNull();
    expect(screen.queryByText("Preparing cancellation for job:first.")).toBeNull();
    expect(screen.getByRole("button", { name: "Cancel Job" })).toBeTruthy();
  });

  it("keeps cancellation denial distinct from authentication failure", async () => {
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
      status: "rejected",
      cause: "denied",
      httpStatus: 403,
      problem: { status: 403, title: "Forbidden" },
      problemSource: "problem-json",
      contractIssues: ["cache-control"]
    }));
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobCancellation
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", { name: /Confirm cancellation for job:first/ }));

    await waitFor(() => {
      expect(visibleNotifications().getByText(/Cancellation was not permitted/)).toBeTruthy();
    });
    expect(visibleNotifications().getByText(/This request did not cancel the Job/)).toBeTruthy();
    expect(screen.queryByText(/signing credential was not accepted/)).toBeNull();
    expect(screen.getByRole("button", { name: "Cancel Job" })).toBeTruthy();
    expect(
      (screen.getByLabelText("Request and response details") as HTMLTextAreaElement)
        .value
    ).toContain('"contractIssues": [\n      "cache-control"');

    await user.click(getJobListRadio("job:second"));
    expect(screen.queryByRole("region", {
      name: "Cancellation attempt"
    })).toBeNull();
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
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobCancellation
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    await user.click(screen.getByRole("button", { name: /Confirm cancellation for job:first/ }));
    await waitFor(() => expect(runJobCancellation).toHaveBeenCalledOnce());
    await user.click(getJobListRadio("job:second"));
    const secondSelection = getJobListRadio("job:second");
    resolveCancellation({
      status: "committed",
      httpStatus: 200,
      response: validJobCancellationResponse("job:first")
    });

    expect(document.activeElement).toBe(secondSelection);
    expect((getJobListRadio("job:second") as HTMLInputElement).checked).toBe(
      true
    );
    const lifecycle = screen.getByRole("region", {
      name: "Selected Job actions"
    });
    expect(within(lifecycle).queryByRole("button", { name: "Cancel Job" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Replace" }));
    expect(within(lifecycle).getByRole("button", {
      name: "Cancel Job"
    })).toBeTruthy();
    expect(lifecycle.textContent).not.toContain(
      "Resolve the cancellation for job:first"
    );
    const firstRow = getJobListRadio("job:first").closest("label");
    expect(firstRow?.textContent).toContain("Cancelled");
  });

  it("rejects conflicting Job metadata across pages", async () => {
    const user = userEvent.setup();
    const first = jobItem("job:first");
    const runJobList = vi
      .fn<() => Promise<JobListResult>>()
      .mockResolvedValueOnce({ status: "success", httpStatus: 200, response: validJobListResponse("project:alpha", [first], testJobListCursor("page_two")) })
      .mockResolvedValueOnce({ status: "success", httpStatus: 200, response: validJobListResponse("project:alpha", [{ ...first, analysisKindRef: testAnalysisKindRef("conflict") }], null) });
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ runJobList }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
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
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await screen.findByRole("button", { name: "Load more jobs" }));

    await within(screen.getByRole("region", { name: "Job list" }))
      .findByText(/Conflicting Job metadata/);
    expect(getJobListRadio("job:first")).toBeTruthy();
    expect(queryJobListRadio("job:second")).toBeNull();
  });

  it("loads a selected Job one request at a time", async () => {
    const user = userEvent.setup();
    const specification = testJobSpecification("13 C atoms; proton spectrum");
    const listed = await jobItemWithSpecification("job:first", specification);
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [listed])
    }));
    let finishJobRead!: (result: JobReadResult) => void;
    const runJobRead = vi.fn(() => new Promise<JobReadResult>((resolve) => {
      finishJobRead = resolve;
    }));
    let finishProviderRead!: (result: JobProviderSelectionReadResult) => void;
    const runJobProviderSelectionRead = vi.fn(
      () => new Promise<JobProviderSelectionReadResult>((resolve) => {
        finishProviderRead = resolve;
      })
    );
    let finishUploadRead!: (result: JobUploadSetReadResult) => void;
    const runJobUploadSetRead = vi.fn(
      () => new Promise<JobUploadSetReadResult>((resolve) => { finishUploadRead = resolve; })
    );
    let finishResultRead!: (result: JobAnalysisResultListResult) => void;
    const runJobAnalysisResultList = vi.fn(
      () => new Promise<JobAnalysisResultListResult>((resolve) => {
        finishResultRead = resolve;
      })
    );
    const emptyResultList: JobAnalysisResultListResult = {
        status: "success",
        httpStatus: 200,
        response: {
          schemaId: JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID,
          jobRef: TEST_JOB_REFS.first,
          results: [],
          nextCursor: null
        }
      };
    let finishAttemptRead!: (result: JobExecutionAttemptListResult) => void;
    const runJobExecutionAttemptList = vi.fn(
      (_request: SignedJobExecutionAttemptListRequest) =>
        new Promise<JobExecutionAttemptListResult>((resolve) => {
          finishAttemptRead = resolve;
        })
    );
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobRead,
      runJobProviderSelectionRead,
      runJobUploadSetRead,
      runJobAnalysisResultList,
      runJobExecutionAttemptList
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));

    await waitFor(() => expect(runJobRead).toHaveBeenCalledOnce());
    for (const name of [
      "Refresh provider selection",
      "Refresh execution attempts",
      "Refresh results"
    ]) {
      const action = screen.getByRole<HTMLButtonElement>("button", { name });
      expect(action.disabled).toBe(true);
      expect(action.getAttribute("aria-busy")).toBe("true");
    }
    await user.click(screen.getByRole("button", { name: "Refresh execution attempts" }));
    await user.click(screen.getByRole("button", { name: "Refresh results" }));
    expect(runJobExecutionAttemptList).not.toHaveBeenCalled();
    expect(runJobAnalysisResultList).not.toHaveBeenCalled();
    finishJobRead({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: JOB_READ_RESPONSE_SCHEMA_ID,
        job: listed,
        specification
      }
    });
    await waitFor(() => expect(runJobProviderSelectionRead).toHaveBeenCalledOnce());
    expect(runJobExecutionAttemptList).not.toHaveBeenCalled();
    expect(runJobUploadSetRead).not.toHaveBeenCalled();
    finishProviderRead({
      status: "success",
      httpStatus: 200,
      response: { providerRefs: [] }
    });
    await waitFor(() => expect(runJobUploadSetRead).toHaveBeenCalledOnce());
    expect(runJobUploadSetRead).toHaveBeenCalledWith(expect.objectContaining({
      signedRequest: expect.objectContaining({
        method: "GET", url: "https://api.example.test/v1/jobs/job:first/uploads"
      })
    }));
    expect(runJobExecutionAttemptList).not.toHaveBeenCalled();
    expect(runJobAnalysisResultList).not.toHaveBeenCalled();
    finishUploadRead({ status: "success", httpStatus: 200, response: [] });
    await waitFor(() => expect(runJobExecutionAttemptList).toHaveBeenCalledOnce());
    await user.click(screen.getByRole("button", { name: "Refresh results" }));
    expect(runJobAnalysisResultList).not.toHaveBeenCalled();
    finishAttemptRead({
      status: "success",
      httpStatus: 200,
      response: {
        attempts: [{
          executionAttemptRef: testExecutionAttemptRef(
            "1".repeat(64)
          ),
          providerRef: testProviderRef("provider:one"),
          state: "in_progress",
          startedAt: "2026-07-30T10:00:00Z",
          updatedAt: "2026-07-30T10:01:00Z",
          providerCondition: null
        }],
        nextCursor: null
      }
    });
    await waitFor(() => expect(runJobAnalysisResultList).toHaveBeenCalledOnce());
    await user.click(screen.getByRole("button", { name: "Refresh execution attempts" }));
    expect(runJobExecutionAttemptList).toHaveBeenCalledOnce();
    finishResultRead(emptyResultList);
    expect(runJobExecutionAttemptList).toHaveBeenCalledWith(
      expect.objectContaining({
        signedRequest: expect.objectContaining({
          method: "GET",
          url: "https://api.example.test/v1/jobs/job:first/execution-attempts?limit=100"
        })
      })
    );
    expect(await within(screen.getByRole("region", {
      name: "Execution attempts"
    })).findByText("provider:one")).toBeTruthy();
    const evidence = developerRequestSnapshot("execution-attempt-list");
    expect(evidence.url).toBe(
      "https://api.example.test/v1/jobs/[redacted]/execution-attempts?limit=100"
    );
    expect(JSON.stringify(evidence)).not.toContain("provider:one");
  });

  it("waits for paginated Job output before loading another Job", async () => {
    const user = userEvent.setup();
    const specification = testJobSpecification("13 C atoms; proton spectrum");
    const first = await jobItemWithSpecification("job:first", specification);
    const second = await jobItemWithSpecification("job:second", specification);
    const third = await jobItemWithSpecification("job:third", specification);
    const jobs = [first, second, third];
    const order: string[] = [];
    const observeSigningMaterialBuild: typeof buildRfc9421SigningMaterial =
      async (input) => {
        const jobReadPath = new URL(input.url).pathname.match(
          /^\/v1\/jobs\/([^/]+)$/
        );
        if (jobReadPath?.[1] !== undefined) {
          order.push(`prepare:${decodeURIComponent(jobReadPath[1])}`);
        }
        return buildRfc9421SigningMaterial(input);
      };
    const runJobRead = vi.fn(async (
      request: SignedJobReadRequest
    ): Promise<JobReadResult> => {
      const job = jobs.find((candidate) =>
        request.signedRequest.url.endsWith(`/jobs/${candidate.jobRef}`)
      );
      if (job === undefined) throw new Error("Expected a listed Job read.");
      return {
        status: "success",
        httpStatus: 200,
        response: {
          schemaId: JOB_READ_RESPONSE_SCHEMA_ID,
          job,
          specification
        }
      };
    });
    let finishAttemptPage!: (result: JobExecutionAttemptListResult) => void;
    const runJobExecutionAttemptList = vi
      .fn<() => Promise<JobExecutionAttemptListResult>>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: {
          attempts: [],
          nextCursor: testExecutionAttemptListCursor("attempt_page")
        }
      })
      .mockImplementationOnce(() => new Promise((resolve) => {
        finishAttemptPage = resolve;
      }))
      .mockResolvedValue({
        status: "success",
        httpStatus: 200,
        response: { attempts: [], nextCursor: null }
      });
    let finishResultPage!: (result: JobAnalysisResultListResult) => void;
    const runJobAnalysisResultList = vi
      .fn<() => Promise<JobAnalysisResultListResult>>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: {
          schemaId: JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID,
          jobRef: first.jobRef,
          results: [],
          nextCursor: null
        }
      })
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: {
          schemaId: JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID,
          jobRef: second.jobRef,
          results: [],
          nextCursor: testAnalysisResultListCursor("page_two")
        }
      })
      .mockImplementationOnce(() => new Promise((resolve) => {
        finishResultPage = resolve;
      }))
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: {
          schemaId: JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID,
          jobRef: third.jobRef,
          results: [],
          nextCursor: null
        }
      });
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      buildSigningMaterial: observeSigningMaterialBuild,
      runJobList: async () => ({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse("project:alpha", jobs)
      }),
      runJobRead,
      runJobProviderSelectionRead: async () => ({
        status: "success",
        httpStatus: 200,
        response: { providerRefs: [] }
      }),
      runJobExecutionAttemptList,
      runJobAnalysisResultList
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    await waitFor(() => expect(runJobAnalysisResultList).toHaveBeenCalledOnce());

    await user.click(screen.getByRole("button", {
      name: "Load more execution attempts"
    }));
    await waitFor(() => {
      expect(runJobExecutionAttemptList).toHaveBeenCalledTimes(2);
    });
    await user.click(getJobListRadio("job:second"));

    order.push("release:attempt-page");
    finishAttemptPage({
      status: "success",
      httpStatus: 200,
      response: { attempts: [], nextCursor: null }
    });
    await waitFor(() => expect(runJobRead).toHaveBeenCalledTimes(2));
    await waitFor(() => {
      expect(runJobAnalysisResultList).toHaveBeenCalledTimes(2);
    });

    await user.click(screen.getByRole("button", { name: "Load more results" }));
    await waitFor(() => expect(runJobAnalysisResultList).toHaveBeenCalledTimes(3));
    await user.click(getJobListRadio("job:third"));

    order.push("release:result-page");
    finishResultPage({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID,
        jobRef: second.jobRef,
        results: [],
        nextCursor: null
      }
    });
    await waitFor(() => expect(runJobRead).toHaveBeenCalledTimes(3));
    await waitFor(() => {
      expect(runJobAnalysisResultList).toHaveBeenCalledTimes(4);
    });
    expect(order).toEqual([
      "prepare:job:first",
      "release:attempt-page",
      "prepare:job:second",
      "release:result-page",
      "prepare:job:third"
    ]);
  });

  it("aborts and clears an execution-attempt read when another Job is selected", async () => {
    const user = userEvent.setup();
    const specification = testJobSpecification("13 C atoms; proton spectrum");
    const first = await jobItemWithSpecification("job:first", specification);
    const second = await jobItemWithSpecification("job:second", specification);
    const attemptReadResolvers: Array<
      (result: JobExecutionAttemptListResult) => void
    > = [];
    const runJobExecutionAttemptList = vi.fn(
      (request: SignedJobExecutionAttemptListRequest) =>
        new Promise<JobExecutionAttemptListResult>((resolve) => {
          expect(request.signal.aborted).toBe(false);
          attemptReadResolvers.push(resolve);
        })
    );
    const runJobRead = vi.fn(async (request: SignedJobReadRequest): Promise<JobReadResult> => ({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: JOB_READ_RESPONSE_SCHEMA_ID,
        job: request.signedRequest.url.includes("job:second") ? second : first,
        specification
      }
    }));
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList: async () => ({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse("project:alpha", [first, second])
      }),
      runJobRead,
      runJobAnalysisResultList: async () => ({
        status: "success",
        httpStatus: 200,
        response: {
          schemaId: JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID,
          jobRef: TEST_JOB_REFS.first,
          results: [],
          nextCursor: null
        }
      }),
      runJobExecutionAttemptList
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    await waitFor(() => expect(runJobExecutionAttemptList).toHaveBeenCalledOnce());
    const request = runJobExecutionAttemptList.mock.calls[0]?.[0];

    await user.click(getJobListRadio("job:second"));
    expect(request?.signal.aborted).toBe(true);
    attemptReadResolvers[0]?.({
      status: "success",
      httpStatus: 200,
      response: {
        attempts: [{
          executionAttemptRef: testExecutionAttemptRef(
            "2".repeat(64)
          ),
          providerRef: testProviderRef("provider:late"),
          state: "succeeded",
          startedAt: "2026-07-30T10:00:00Z",
          updatedAt: "2026-07-30T10:02:00Z",
          providerCondition: null
        }],
        nextCursor: null
      }
    });
    await waitFor(() => expect(runJobExecutionAttemptList).toHaveBeenCalledTimes(2));
    expect(within(screen.getByRole("region", {
      name: "Execution attempts"
    })).getByRole("status").textContent).toContain("Loading execution attempts");
    expect(within(screen.getByRole("region", {
      name: "Execution attempts"
    })).queryByText("provider:late")).toBeNull();
    attemptReadResolvers[1]?.({
      status: "success",
      httpStatus: 200,
      response: { attempts: [], nextCursor: null }
    });
    await act(async () => Promise.resolve());
  });

  it("exposes result content only after the byte check succeeds", async () => {
    const user = userEvent.setup();
    const specification = testJobSpecification("13 C atoms; proton spectrum");
    const listed = await jobItemWithSpecification("job:first", specification);
    const resultRef = testAnalysisResultRef("a".repeat(64));
    const resultItem = {
      analysisResultRef: resultRef,
      executionAttemptRef: testExecutionAttemptRef("1".repeat(64)),
      providerRef: testProviderRef("provider:one"),
      resultSchemaId: testResultSchemaId("nmr.result.v1"),
      resultFingerprint: FINGERPRINT,
      resultByteLength: 7,
      createdAt: "2026-07-13T10:00:00Z"
    };
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [listed])
    }));
    const runJobRead = vi.fn(async (): Promise<JobReadResult> => ({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: JOB_READ_RESPONSE_SCHEMA_ID,
        job: listed,
        specification
      }
    }));
    const runJobAnalysisResultList = vi.fn(
      async (): Promise<JobAnalysisResultListResult> => ({
        status: "success",
        httpStatus: 200,
        response: {
          schemaId: JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID,
          jobRef: TEST_JOB_REFS.first,
          results: [resultItem],
          nextCursor: null
        }
      })
    );
    const runJobAnalysisResultRead = vi.fn(async (): Promise<JobAnalysisResultReadResult> => ({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA_ID,
        jobRef: TEST_JOB_REFS.first,
        analysisResultRef: resultRef,
        executionAttemptRef: resultItem.executionAttemptRef,
        providerRef: resultItem.providerRef,
        resultSchemaId: resultItem.resultSchemaId,
        resultFingerprint: resultItem.resultFingerprint,
        resultByteLength: 7,
        createdAt: resultItem.createdAt,
        canonicalResultBase64: testCanonicalBase64("eyJ4IjoxfQ==")
      }
    }));
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobRead,
      runJobAnalysisResultList,
      runJobAnalysisResultRead
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    await waitFor(() => expect(screen.getByText("provider:one")).toBeTruthy());
    await waitFor(() => expect(runJobAnalysisResultList).toHaveBeenCalledOnce());
    await user.click(screen.getByRole("button", { name: new RegExp(`View result ${resultRef} from provider:one`) }));
    await screen.findByRole("region", { name: "Result content" });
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
      })
    );
    expect(screen.getByRole("region", { name: "Result content" })).toBeTruthy();
  });

  it("keeps published result reads available during a Jobs refresh", async () => {
    const user = userEvent.setup();
    const listedJob = jobItem("job:first");
    const listedResult = {
      analysisResultRef: testAnalysisResultRef("a".repeat(64)),
      executionAttemptRef: testExecutionAttemptRef("1".repeat(64)),
      providerRef: testProviderRef("provider:one"),
      resultSchemaId: testResultSchemaId("nmr.result.v1"),
      resultFingerprint: FINGERPRINT,
      resultByteLength: 7,
      createdAt: "2026-07-13T10:00:00Z"
    };
    let finishJobRefresh!: (result: JobListResult) => void;
    const runJobList = vi
      .fn<() => Promise<JobListResult>>()
      .mockResolvedValueOnce({
        status: "success",
        httpStatus: 200,
        response: validJobListResponse("project:alpha", [listedJob])
      })
      .mockImplementationOnce(() => new Promise((resolve) => {
        finishJobRefresh = resolve;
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
    const runJobAnalysisResultRead = vi.fn(
      async (): Promise<JobAnalysisResultReadResult> => ({
        status: "network-error",
        message: "Read attempted."
      })
    );
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobAnalysisResultList,
      runJobAnalysisResultRead
    }} />);

    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    await screen.findByRole("button", { name: /View result/ });
    const listJobs = screen.getByRole("button", { name: "Refresh jobs" });
    await user.click(listJobs);
    await waitFor(() => expect(runJobList).toHaveBeenCalledTimes(2));

    expect(screen.getByRole("button", {
      name: "Refresh jobs"
    }).getAttribute("aria-busy")).toBe("true");
    const availableResult = screen.getByRole("button", { name: /View result/ });
    expect((availableResult as HTMLButtonElement).disabled).toBe(false);
    await user.click(availableResult);
    await waitFor(() => expect(runJobAnalysisResultRead).toHaveBeenCalledOnce());
    expect(runJobAnalysisResultRead).toHaveBeenCalledWith(
      expect.objectContaining({
        signedRequest: expect.objectContaining({
          method: "GET",
          url: `https://api.example.test/v1/jobs/job:first/analysis-results/${listedResult.analysisResultRef}`
        })
      })
    );

    finishJobRefresh({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [listedJob])
    });
    await waitFor(() => {
      expect(screen.getByRole("button", {
        name: "Refresh jobs"
      }).getAttribute("aria-busy")).toBe("false");
    });
  });

  it("aborts and suppresses stale result discovery after selecting another Job", async () => {
    const user = userEvent.setup();
    const resultResolvers: Array<(
      result: JobAnalysisResultListResult
    ) => void> = [];
    const resultSignals: AbortSignal[] = [];
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({
      status: "success",
      httpStatus: 200,
      response: validJobListResponse("project:alpha", [jobItem("job:first"), jobItem("job:second")])
    }));
    const runJobAnalysisResultList = vi.fn(async (request: { signal: AbortSignal }): Promise<JobAnalysisResultListResult> => {
      resultSignals.push(request.signal);
      return new Promise((resolve) => { resultResolvers.push(resolve); });
    });
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ runJobList, runJobAnalysisResultList }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    await waitFor(() => expect(runJobAnalysisResultList).toHaveBeenCalledOnce());
    const pendingDetails = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    const pendingSnapshot = JSON.parse(pendingDetails.value);
    expect(pendingSnapshot).toMatchObject({ owner: "result-list", method: "GET" });
    expect(pendingSnapshot).not.toHaveProperty("outcome");
    expect(pendingDetails.value).not.toContain("job:first");
    await user.click(getJobListRadio("job:second"));
    expect(resultSignals[0]?.aborted).toBe(true);
    resultResolvers[0]?.({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID,
        jobRef: TEST_JOB_REFS.first,
        results: [{
          analysisResultRef: testAnalysisResultRef("c".repeat(64)),
          executionAttemptRef: testExecutionAttemptRef("2".repeat(64)),
          providerRef: testProviderRef("provider:stale"),
          resultSchemaId: testResultSchemaId("stale"),
          resultFingerprint: FINGERPRINT,
          resultByteLength: 1,
          createdAt: "2026-07-13T10:00:00Z"
        }],
        nextCursor: null
      }
    });
    await waitFor(() => expect(runJobAnalysisResultList).toHaveBeenCalledTimes(2));
    expect(within(screen.getByRole("region", {
      name: "Analysis results"
    })).queryByText("provider:stale")).toBeNull();
    resultResolvers[1]?.({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID,
        jobRef: requireJobRef("second Job", "job:second"),
        results: [],
        nextCursor: null
      }
    });
    await screen.findByText("No results.");
  });

  it("rejects detached result commands after Job authority changes", async () => {
    const user = userEvent.setup();
    const buildSigningMaterial = vi.fn<typeof buildRfc9421SigningMaterial>(
      buildRfc9421SigningMaterial
    );
    const resultRef = testAnalysisResultRef("d".repeat(64));
    const listedResult = {
      analysisResultRef: resultRef,
      executionAttemptRef: testExecutionAttemptRef("1".repeat(64)),
      providerRef: testProviderRef("provider:one"),
      resultSchemaId: testResultSchemaId("nmr.result.v1"),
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
      async (
        _request: SignedJobAnalysisResultListRequest
      ): Promise<JobAnalysisResultListResult> => ({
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
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      buildSigningMaterial,
      runJobList,
      runJobAnalysisResultList,
      runJobAnalysisResultRead
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));

    const loadMore = await screen.findByRole("button", {
      name: "Load more results"
    });
    const open = screen.getByRole("button", { name: /View result/ });
    const secondJob = getJobListRadio("job:second");
    act(() => secondJob.click());
    await waitFor(() => {
      expect(runJobAnalysisResultList).toHaveBeenCalledTimes(2);
    });
    expect(runJobAnalysisResultList.mock.calls[1]?.[0].signedRequest.url).toBe(
      "https://api.example.test/v1/jobs/job:second/analysis-results?limit=100"
    );

    buildSigningMaterial.mockClear();
    act(() => {
      loadMore.click();
      open.click();
    });
    expect(buildSigningMaterial).not.toHaveBeenCalled();
    expect(runJobAnalysisResultList).toHaveBeenCalledTimes(2);
    expect(runJobAnalysisResultRead).not.toHaveBeenCalled();
  });

  it("admits one pending result read and retains safe evidence on port failure", async () => {
    const user = userEvent.setup();
    const resultRef = testAnalysisResultRef("d".repeat(64));
    const listedResult = {
      analysisResultRef: resultRef,
      executionAttemptRef: testExecutionAttemptRef("1".repeat(64)),
      providerRef: testProviderRef("provider:one"),
      resultSchemaId: testResultSchemaId("nmr.result.v1"),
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
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobAnalysisResultList,
      runJobAnalysisResultRead
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    const openResult = await screen.findByRole("button", { name: /View result/ });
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
    const settledDetails = screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement;
    expect(JSON.parse(settledDetails.value).outcome).toEqual({
      kind: "client",
      cause: "port-failure",
      message: "The result-read port failed after signed request handoff."
    });
    expect(settledDetails.value).not.toContain(privateFailure);
    expect(screen.getByRole("button", { name: "Retry selected result" })).toBeTruthy();
  });

  it("surfaces the transport response limit without duplicating its size policy", async () => {
    const user = userEvent.setup();
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({ status: "success", httpStatus: 200, response: validJobListResponse("project:alpha", [jobItem("job:first")]) }));
    const runJobAnalysisResultList = vi.fn(async (): Promise<JobAnalysisResultListResult> => ({ status: "response-too-large", httpStatus: 200, message: "Job-analysis-result-list response exceeded the client limit." }));
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ runJobList, runJobAnalysisResultList }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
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
    const buildSigningMaterial = vi.fn<typeof buildRfc9421SigningMaterial>(
      buildRfc9421SigningMaterial
    );
    const resultRef = testAnalysisResultRef("d".repeat(64));
    const listedResult = {
      analysisResultRef: resultRef,
      executionAttemptRef: testExecutionAttemptRef("1".repeat(64)),
      providerRef: testProviderRef("provider:one"),
      resultSchemaId: testResultSchemaId("nmr.result.v1"),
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
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      buildSigningMaterial,
      runJobList,
      runJobAnalysisResultList,
      runJobAnalysisResultRead
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    const open = await screen.findByRole("button", { name: /View result/ }) as HTMLButtonElement;

    await user.click(screen.getByRole("button", { name: "Refresh results" }));
    await waitFor(() => expect(runJobAnalysisResultList).toHaveBeenCalledTimes(2));
    buildSigningMaterial.mockClear();
    expect(open.disabled).toBe(true);
    open.removeAttribute("disabled");
    await user.click(open);
    expect(buildSigningMaterial).not.toHaveBeenCalled();
    expect(runJobAnalysisResultRead).not.toHaveBeenCalled();

    finishRefresh({ status: "network-error", message: "Refresh failed." });
    await screen.findByText("Refresh failed.");
    const restoredResult = screen.getByRole("button", { name: /View result/ });
    expect((restoredResult as HTMLButtonElement).disabled).toBe(false);
    await user.click(restoredResult);
    await waitFor(() => expect(runJobAnalysisResultRead).toHaveBeenCalledOnce());
  });

  it("preserves result reads and content across pagination, revalidation and failed revalidation", async () => {
    const user = userEvent.setup();
    const resultRef = testAnalysisResultRef("e".repeat(64));
    const listedResult = {
      analysisResultRef: resultRef,
      executionAttemptRef: testExecutionAttemptRef("1".repeat(64)),
      providerRef: testProviderRef("provider:one"),
      resultSchemaId: testResultSchemaId("nmr.result.v1"),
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
        executionAttemptRef: listedResult.executionAttemptRef,
        providerRef: listedResult.providerRef,
        resultSchemaId: listedResult.resultSchemaId,
        resultFingerprint: listedResult.resultFingerprint,
        resultByteLength: listedResult.resultByteLength,
        createdAt: listedResult.createdAt,
        canonicalResultBase64: testCanonicalBase64("eyJ4IjoxfQ==")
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
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runJobList,
      runJobAnalysisResultList,
      runJobAnalysisResultRead
    }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    await user.click(await screen.findByRole("button", { name: /View result/ }));
    await waitFor(() => expect(runJobAnalysisResultRead).toHaveBeenCalledOnce());

    const loadMore = screen.getByRole("button", { name: "Load more results" });
    fireEvent.click(loadMore);
    fireEvent.click(loadMore);
    await waitFor(() => expect(runJobAnalysisResultList).toHaveBeenCalledTimes(2));
    expect(readSignals[0]?.aborted).toBe(false);
    finishRead(readSuccess);
    await screen.findByRole("region", { name: "Result content" });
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
      screen.getByText("1 result.")
    ).toBeTruthy());

    await user.click(screen.getByRole("button", { name: /View result/ }));
    await waitFor(() => expect(runJobAnalysisResultRead).toHaveBeenCalledTimes(2));
    await user.click(screen.getByRole("button", { name: "Refresh results" }));
    await waitFor(() => expect(runJobAnalysisResultList).toHaveBeenCalledTimes(3));
    expect(readSignals[1]?.aborted).toBe(false);
    expect(screen.queryByRole("region", { name: "Result content" })).toBeNull();
    finishRead(readSuccess);
    await screen.findByRole("region", { name: "Result content" });
    finishRefresh({ status: "network-error", message: "Refresh failed." });
    await screen.findByText("Refresh failed.");
    expect(screen.getByRole("region", { name: "Result content" })).toBeTruthy();
  });

  it("retains result metadata when a full refresh fails", async () => {
    const user = userEvent.setup();
    const resultRef = testAnalysisResultRef("d".repeat(64));
    const listedResult = { analysisResultRef: resultRef, executionAttemptRef: testExecutionAttemptRef("1".repeat(64)), providerRef: testProviderRef("provider:one"), resultSchemaId: testResultSchemaId("nmr.result.v1"), resultFingerprint: FINGERPRINT, resultByteLength: 7, createdAt: "2026-07-13T10:00:00Z" };
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({ status: "success", httpStatus: 200, response: validJobListResponse("project:alpha", [jobItem("job:first")]) }));
    const runJobAnalysisResultList = vi
      .fn<() => Promise<JobAnalysisResultListResult>>()
      .mockResolvedValueOnce({ status: "success", httpStatus: 200, response: { schemaId: JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID, jobRef: TEST_JOB_REFS.first, results: [listedResult], nextCursor: null } })
      .mockResolvedValueOnce({ status: "network-error", message: "Refresh failed." });
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ runJobList, runJobAnalysisResultList }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    await waitFor(() => expect(screen.getByText("provider:one")).toBeTruthy());
    await user.click(screen.getByRole("button", { name: "Refresh results" }));
    await waitFor(() => expect(screen.getByText("Refresh failed.")).toBeTruthy());
    expect(screen.getByText("provider:one")).toBeTruthy();
    expect(screen.queryByText("No results.")).toBeNull();
  });

  it("rejects conflicting AnalysisResult metadata across full refreshes", async () => {
    const user = userEvent.setup();
    const resultRef = testAnalysisResultRef("d".repeat(64));
    const first = { analysisResultRef: resultRef, executionAttemptRef: testExecutionAttemptRef("1".repeat(64)), providerRef: testProviderRef("provider:one"), resultSchemaId: testResultSchemaId("nmr.result.v1"), resultFingerprint: FINGERPRINT, resultByteLength: 7, createdAt: "2026-07-13T10:00:00Z" };
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({ status: "success", httpStatus: 200, response: validJobListResponse("project:alpha", [jobItem("job:first")]) }));
    const runJobAnalysisResultList = vi
      .fn<() => Promise<JobAnalysisResultListResult>>()
      .mockResolvedValueOnce({ status: "success", httpStatus: 200, response: { schemaId: JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID, jobRef: TEST_JOB_REFS.first, results: [first], nextCursor: null } })
      .mockResolvedValueOnce({ status: "success", httpStatus: 200, response: { schemaId: JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID, jobRef: TEST_JOB_REFS.first, results: [{ ...first, resultFingerprint: testFingerprint("0".repeat(64)) }], nextCursor: null } });
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ runJobList, runJobAnalysisResultList }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    await waitFor(() => expect(screen.getByText("provider:one")).toBeTruthy());

    await user.click(screen.getByRole("button", { name: "Refresh results" }));

    const results = within(
      screen.getByRole("region", { name: "Analysis results" })
    );
    await results.findByText(
      "The API returned different metadata for an AnalysisResult already shown. Refresh the Job before opening results again."
    );
    expect(results.getByText("provider:one")).toBeTruthy();
    expect(results.getByLabelText(FINGERPRINT)).toBeTruthy();
    expect(results.queryByText(`sha256:${"0".repeat(64)}`)).toBeNull();
  });

  it("rejects conflicting AnalysisResult metadata across pages", async () => {
    const user = userEvent.setup();
    const resultRef = testAnalysisResultRef("e".repeat(64));
    const first = { analysisResultRef: resultRef, executionAttemptRef: testExecutionAttemptRef("1".repeat(64)), providerRef: testProviderRef("provider:one"), resultSchemaId: testResultSchemaId("nmr.result.v1"), resultFingerprint: FINGERPRINT, resultByteLength: 7, createdAt: "2026-07-13T10:00:00Z" };
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({ status: "success", httpStatus: 200, response: validJobListResponse("project:alpha", [jobItem("job:first")]) }));
    const runJobAnalysisResultList = vi
      .fn<() => Promise<JobAnalysisResultListResult>>()
      .mockResolvedValueOnce({ status: "success", httpStatus: 200, response: { schemaId: JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID, jobRef: TEST_JOB_REFS.first, results: [first], nextCursor: testAnalysisResultListCursor("page_two") } })
      .mockResolvedValueOnce({ status: "success", httpStatus: 200, response: { schemaId: JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID, jobRef: TEST_JOB_REFS.first, results: [{ ...first, providerRef: testProviderRef("provider:conflict") }], nextCursor: null } });
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ runJobList, runJobAnalysisResultList }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    await user.click(await screen.findByRole("button", { name: "Load more results" }));
    await within(screen.getByRole("region", { name: "Analysis results" }))
      .findByText("The API returned different metadata for an AnalysisResult already shown. Refresh the Job before opening results again.");
    expect(screen.getByText("provider:one")).toBeTruthy();
    expect(screen.queryByText("provider:conflict")).toBeNull();
    expectDeveloperAggregationConflict(
      "result-list",
      "The API returned different metadata for an AnalysisResult already shown. Refresh the Job before opening results again."
    );
  });

  it("redacts result-read errors and retries the selected result route", async () => {
    const user = userEvent.setup();
    const resultRef = testAnalysisResultRef("f".repeat(64));
    const listedResult = { analysisResultRef: resultRef, executionAttemptRef: testExecutionAttemptRef("1".repeat(64)), providerRef: testProviderRef("provider:one"), resultSchemaId: testResultSchemaId("nmr.result.v1"), resultFingerprint: FINGERPRINT, resultByteLength: 7, createdAt: "2026-07-13T10:00:00Z" };
    const runJobList = vi.fn(async (): Promise<JobListResult> => ({ status: "success", httpStatus: 200, response: validJobListResponse("project:alpha", [jobItem("job:first")]) }));
    const runJobAnalysisResultList = vi.fn(async (): Promise<JobAnalysisResultListResult> => ({ status: "success", httpStatus: 200, response: { schemaId: JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID, jobRef: TEST_JOB_REFS.first, results: [listedResult], nextCursor: null } }));
    const runJobAnalysisResultRead = vi.fn(async (
      _request: unknown
    ): Promise<JobAnalysisResultReadResult> => ({ status: "problem", httpStatus: 502, retryAfterMs: 60_000, problem: { status: 502, title: `Failed ${resultRef}` }, problemSource: "fallback" }));
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ runJobList, runJobAnalysisResultList, runJobAnalysisResultRead }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
    await user.click(await findJobListRadio("job:first"));
    await user.click(await screen.findByRole("button", { name: /View result/ }));
    await waitFor(() => expect(within(screen.getByRole("region", {
      name: "Analysis results"
    })).getByRole("alert").textContent).toContain("[redacted]"));
    expect(within(screen.getByRole("region", {
      name: "Analysis results"
    })).getByRole("alert").textContent).not.toContain(resultRef);
    await user.click(screen.getByRole("button", { name: "Retry selected result" }));
    await waitFor(() => expect(runJobAnalysisResultRead).toHaveBeenCalledTimes(2));
    expect(runJobAnalysisResultRead.mock.calls[1]?.[0]).toMatchObject({
      signedRequest: {
        url: `https://api.example.test/v1/jobs/job:first/analysis-results/${resultRef}`
      }
    });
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
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ signSigningMaterial, runJobList }} />);
    await enterReadyCredential(user);
    await selectProjectScope(user);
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
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ signSigningMaterial, runJobCreate }} />);
    await enterReadyCredential(user);
    await enterJobCreateForm(user);
    await user.click(screen.getByRole("button", { name: "Create job" }));
    await waitFor(() => expect(visibleNotifications().getByText(
      "Job submission in Project project:alpha: Job creation could not be prepared. No request was sent."
    )).toBeTruthy());
    expect(runJobCreate).not.toHaveBeenCalled();
  });

  it("retains and retries a Project page that repeats its cursor", async () => {
    const user = userEvent.setup();
    const runProjectList = vi
      .fn<() => Promise<ProjectListResult>>()
      .mockResolvedValueOnce({ status: "success", httpStatus: 200, response: { schemaId: PROJECT_LIST_RESPONSE_SCHEMA_ID, projects: [testProject("project:alpha")], nextCursor: testProjectListCursor("page_two") } })
      .mockResolvedValueOnce({ status: "success", httpStatus: 200, response: { schemaId: PROJECT_LIST_RESPONSE_SCHEMA_ID, projects: [], nextCursor: testProjectListCursor("page_two") } })
      .mockResolvedValueOnce({ status: "success", httpStatus: 200, response: { schemaId: PROJECT_LIST_RESPONSE_SCHEMA_ID, projects: [testProject("project:next")], nextCursor: null } });
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ runProjectList }} />);
    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Refresh projects" }));
    await waitFor(() => expect(screen.getByLabelText("Project")).toBeTruthy());
    await user.selectOptions(projectScopeSelect(), "project:alpha");
    await user.click(screen.getByRole("button", { name: "Load more projects" }));
    const retryProjectPage = await screen.findByRole("button", {
      name: "Retry project page"
    });
    expect(screen.getAllByRole("alert").some(
      (alert) => alert.textContent?.includes(
        "Project-list response repeated an already consumed cursor."
      )
    )).toBe(true);
    expect(projectScopeSelect().value).toBe("project:alpha");
    const developerDetails = JSON.parse((screen.getByLabelText(
      "Request and response details"
    ) as HTMLTextAreaElement).value);
    expect(developerDetails.outcome).toEqual({
      kind: "client",
      cause: "malformed-response",
      responseStatus: 200,
      message: "Project-list response repeated an already consumed cursor."
    });
    await user.click(retryProjectPage);
    await waitFor(() => expect(screen.getByRole("option", { name: "project:next" })).toBeTruthy());
    expect(projectScopeSelect().value).toBe("project:alpha");
  });

  it("clears an absent Project only after a paginated refresh is exhaustive", async () => {
    const user = userEvent.setup();
    const runProjectList = vi
      .fn<() => Promise<ProjectListResult>>()
      .mockResolvedValueOnce({ status: "success", httpStatus: 200, response: { schemaId: PROJECT_LIST_RESPONSE_SCHEMA_ID, projects: [testProject("project:alpha")], nextCursor: null } })
      .mockResolvedValueOnce({ status: "success", httpStatus: 200, response: { schemaId: PROJECT_LIST_RESPONSE_SCHEMA_ID, projects: [testProject("project:next")], nextCursor: testProjectListCursor("page_two") } })
      .mockResolvedValueOnce({ status: "success", httpStatus: 200, response: { schemaId: PROJECT_LIST_RESPONSE_SCHEMA_ID, projects: [testProject("project:last")], nextCursor: null } });
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ runProjectList }} />);
    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Refresh projects" }));
    await waitFor(() => expect(screen.getByLabelText("Project")).toBeTruthy());
    await user.selectOptions(projectScopeSelect(), "project:alpha");
    await user.click(screen.getByRole("button", { name: "Refresh projects" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Load more projects" })).toBeTruthy());
    expect(projectScopeSelect().value).toBe("project:alpha");
    await user.click(screen.getByRole("button", { name: "Load more projects" }));
    await waitFor(() => expect(projectScopeSelect().value).toBe(""));
    expect(within(screen.getByRole("region", {
      name: "Job list"
    })).queryByRole("status")).toBeNull();
  });

  it("retains and retries AnalysisKind pages with permission-honest copy", async () => {
    const user = userEvent.setup();
    const runAnalysisKindList = vi
      .fn<() => Promise<AnalysisKindListResult>>()
      .mockResolvedValueOnce({ status: "success", httpStatus: 200, response: { schemaId: ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID, projectRef: testProjectRef("project:alpha"), analysisKinds: [{ analysisKindRef: testAnalysisKindRef("first"), name: "First" }], nextCursor: testAnalysisKindListCursor("a2luZA") } })
      .mockResolvedValueOnce({ status: "network-error", message: "Kind page failed." })
      .mockResolvedValueOnce({ status: "success", httpStatus: 200, response: { schemaId: ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID, projectRef: testProjectRef("project:alpha"), analysisKinds: [{ analysisKindRef: testAnalysisKindRef("second"), name: "Second" }], nextCursor: null } });
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ runAnalysisKindList }} />);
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
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ runAnalysisKindList }} />);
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
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ runAnalysisKindList }} />);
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
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ runAnalysisKindList }} />);
    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Refresh projects" }));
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
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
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
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{
      runAnalysisKindList
    }} />);
    await enterReadyCredential(user);
    await user.click(screen.getByRole("button", { name: "Refresh projects" }));
    await user.selectOptions(await screen.findByLabelText("Project"), "project:alpha");

    await within(screen.getByRole("region", { name: "Project scope" }))
      .findByText(/Conflicting AnalysisKind metadata/);
    expect(screen.queryByRole("option", { name: /first/ })).toBeNull();
  });
});

function getCreateJobSection() {
  return within(screen.getByRole("region", { name: "Create job" }));
}

function jobRadioNameMatches(accessibleName: string, jobRef: string) {
  return accessibleName.split(/\s+/).includes(jobRef);
}

function getJobListRadio(jobRef: string) {
  return within(screen.getByRole("region", { name: "Job list" })).getByRole(
    "radio",
    { name: (accessibleName) => jobRadioNameMatches(accessibleName, jobRef) }
  );
}

function queryJobListRadio(jobRef: string) {
  return within(screen.getByRole("region", { name: "Job list" })).queryByRole(
    "radio",
    { name: (accessibleName) => jobRadioNameMatches(accessibleName, jobRef) }
  );
}

function findJobListRadio(jobRef: string) {
  return within(screen.getByRole("region", { name: "Job list" })).findByRole(
    "radio",
    { name: (accessibleName) => jobRadioNameMatches(accessibleName, jobRef) }
  );
}

function developerRequestSnapshots() {
  return [
    screen.getByLabelText("Request and response details"),
    ...screen.queryAllByLabelText(/Earlier request and response details/)
  ].map((field) => JSON.parse((field as HTMLTextAreaElement).value));
}

function developerRequestSnapshot(owner: string) {
  const snapshot = developerRequestSnapshots().find(
    (candidate) => candidate.owner === owner
  );
  if (snapshot === undefined) {
    throw new Error(`No retained developer request belongs to ${owner}.`);
  }
  return snapshot;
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

async function waitForCurrentProviderSelection(panel: HTMLElement, reference: string) {
  await within(panel).findByText(reference);
  await waitFor(() => expect(within(panel).getByRole("button", {
    name: "Refresh provider selection"
  }).getAttribute("aria-busy")).toBe("false"));
}

async function selectProjectScope(
  user: ReturnType<typeof userEvent.setup>,
  projectRef = "project:alpha"
) {
  if (screen.queryByLabelText("Project") === null) {
    await user.click(screen.getByRole("button", { name: "Refresh projects" }));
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
    expect(screen.getByRole("button", { name: "Replace" })).toBeTruthy();
  });
}

async function enterCredential(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByLabelText("Use a credential"));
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
      expect(screen.getByRole("button", { name: "Replace" })).toBeTruthy();
    });
  }
}

async function enterJobCreateForm(
  user: ReturnType<typeof userEvent.setup>,
  specification = JSON.stringify({ charge: 0, basis: "sto-3g" })
) {
  await enterJobCreateFormWithValues(user, {
    projectRef: testProjectRef("project:alpha"),
    analysisKindRef: testAnalysisKindRef("nmr"),
    specification
  });
}

function submissionIdentityValue(
  label: "Operation reference"
): string {
  const disclosure = screen.getByText("Advanced submission identity")
    .closest("details");
  expect(disclosure).not.toBeNull();
  const term = within(disclosure!).getByText(label, { selector: "dt" });
  const definition = term.nextElementSibling;
  expect(definition?.tagName).toBe("DD");
  return definition?.textContent ?? "";
}

async function enterJobCreateFormWithValues(
  user: ReturnType<typeof userEvent.setup>,
  values: {
    projectRef: string;
    analysisKindRef: string;
    description?: string;
    specification: string;
  }
) {
  await selectProjectScope(user, values.projectRef);
  await selectAnalysisKind(user, values.analysisKindRef);
  fireEvent.change(screen.getByLabelText("New Job description"), {
    target: { value: values.description ?? "Proton reference calculation" }
  });
  const specification = screen.getByLabelText(
    "Analysis input"
  ) as HTMLTextAreaElement;
  fireEvent.change(specification, { target: { value: values.specification } });
}

const FINGERPRINT = testFingerprint("a".repeat(64));

function expectEditableTextControlsToHaveHints(): void {
  const textInputTypes = new Set([
    "email", "number", "password", "search", "tel", "text", "url"
  ]);
  for (const control of document.querySelectorAll<
    HTMLInputElement | HTMLTextAreaElement
  >("input, textarea")) {
    if (control instanceof HTMLInputElement &&
        !textInputTypes.has(control.type)) continue;
    if (control.readOnly) continue;
    expect(
      control.placeholder.trim(),
      control.getAttribute("aria-label") ?? control.id
    ).not.toBe("");
  }
}

function jobItem(jobRef: string): JobListItem {
  return {
    submitterRef: testPrincipalRef("principal:one"),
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
    state: "open"
  };
}

async function jobItemWithSpecification(
  jobRef: string,
  specification: ReturnType<typeof testJobSpecification>
): Promise<JobListItem> {
  return {
    ...jobItem(jobRef),
    specificationFingerprint: await jobSpecificationFingerprint(specification)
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
    submitterRef: testPrincipalRef("principal:one"),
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

function validJobReadForCreate(
  receipt = validJobCreateResponse(),
  specification = testJobSpecification(JSON.stringify({ charge: 0, basis: "sto-3g" })),
  jobOverrides: Partial<JobListItem> = {}
): Extract<JobReadResult, { status: "success" }> {
  return {
    status: "success",
    httpStatus: 200,
    response: {
      schemaId: JOB_READ_RESPONSE_SCHEMA_ID,
      job: {
        submitterRef: receipt.submitterRef,
        analysisKindRef: receipt.analysisKindRef,
        createdAt: receipt.createdAt,
        description: requireJobDescription(
          "current Job description",
          "Proton reference calculation"
        ),
        jobRef: receipt.jobRef,
        operationRef: receipt.operationRef,
        projectRef: receipt.projectRef,
        requestFingerprint: receipt.requestFingerprint,
        specificationFingerprint: receipt.specificationFingerprint,
        state: "open",
        ...jobOverrides
      },
      specification
    }
  };
}

function validJobCancellationResponse(
  jobRef: string
): Extract<JobCancellationResult, { status: "committed" }>["response"] {
  return {
    schemaId: JOB_CANCELLATION_RESPONSE_SCHEMA_ID,
    job: { ...jobItem(jobRef), state: "cancelled" }
  };
}

function visibleNotifications() {
  return within(screen.getByRole("region", { name: "Notifications" }));
}

async function findNotification(text: Parameters<typeof screen.findByText>[0]) {
  return within(await screen.findByRole("region", { name: "Notifications" })).findByText(text);
}
