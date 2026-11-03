// @vitest-environment jsdom
import { createProjectUsageController } from "../../../src/features/workspace/project-usage-controller";
import { refreshResource } from "../helpers/refreshable-resource";
import { act, cleanup, fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { discoveryFailureFromResult } from "../../../src/features/workspace/discovery-failure";
import type { AnalysisProviderListItem } from "../../../src/api/analysis-provider-list";
import { isUploadRef } from "../../../src/api/upload-metadata";
import { requireJobRef } from "../../../src/api/job-ref";
import { requireJobDescription } from "../../../src/api/job-description";
import { JOB_CREATE_RESPONSE_SCHEMA_ID } from "../../../src/api/job-create";
import {
  JOB_CANCELLATION_RESPONSE_SCHEMA_ID
} from "../../../src/api/job-cancellation";
import {
  ColumnWorkspaceView,
  columnFailureMessage
} from "../../../src/features/workspace/ColumnWorkspace";
import {
  WORKSPACE_COLUMN_DEFINITIONS
} from "../../../src/features/workspace/workspace-column-definitions";
import { runningAnalysisKindDiscovery } from "../../../src/features/workspace/analysis-kind-discovery-state";
import type {
  WorkspaceCommands,
  WorkspaceSnapshot
} from "../../../src/features/workspace/workspace-view";
import { runningAnalysisResultList } from "../../../src/features/workspace/analysis-result-state";
import { runningJobList } from "../../../src/features/workspace/job-list-state";
import { selectJobSnapshot } from "../../../src/features/workspace/selected-job-state";
import { jobSnapshot } from "../helpers/job-snapshot";
import { testJobSpecification } from "../helpers/job-specification";
import {
  testAnalysisKindListCursor,
  testAnalysisProviderListCursor,
  testAnalysisResultListCursor,
  testExecutionAttemptListCursor,
  testJobListCursor,
  testProjectListCursor
} from "../helpers/list-cursor-token";
import {
  analysisKindRef,
  analysisResultRef,
  executionAttemptRef,
  principalRef,
  projectRef,
  providerRef
} from "../helpers/public-api-refs";

import { stubFileTransfer } from "../helpers/file-transfer";
import { archiveUpload } from "../../../src/features/workspace/upload-archive";
vi.mock("../../../src/features/workspace/upload-archive", () => ({ archiveUpload: vi.fn(async (file: File) => file) }));

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function expectTransientMutationControl(
  container: HTMLElement,
  label: string
): void {
  const control = within(container).getByRole<HTMLButtonElement>("button", {
    name: label
  });
  expect(control.disabled).toBe(true);
  expect(control.getAttribute("aria-busy")).toBe("true");
  const controlGroup = control.parentElement;
  if (controlGroup === null) throw new Error(`${label} has no control group.`);
  const separateProgress = Array.from(controlGroup.querySelectorAll(
    '[role="status"], [aria-live]'
  )).filter((element) => element.textContent?.trim() !== "");
  expect(separateProgress).toEqual([]);
}

function expectInterruptionControl(
  container: HTMLElement,
  label: string
): void {
  const control = within(container).getByRole<HTMLButtonElement>("button", {
    name: label
  });
  expect(control.disabled).toBe(false);
  expect(container.querySelector('[role="status"], [aria-live]')).toBeNull();
}

function expectProviderDirectoryOnly(
  container: HTMLElement,
  expectedProviders: readonly AnalysisProviderListItem[]
): void {
  const cards = within(container).queryAllByRole("article");
  expect(cards).toHaveLength(expectedProviders.length);
  for (const provider of expectedProviders) {
    const reference = within(container).getByLabelText(provider.providerRef);
    expect(cards).toContain(reference.closest("article"));
  }
  expect(within(container).queryByText("For this Job")).toBeNull();
}

describe("ColumnWorkspace", () => {
  it.each(["jobs", "analyses"] as const)("names the read control and respects Retry-After without guessing a %s failure cause", (subject) => {
    const failure = discoveryFailureFromResult({ status: "problem", httpStatus: 429,
      problemSource: "fallback", problem: { status: 429, title: "HTTP 429" }, retryAfterMs: 60_000 }, []);
    const text = columnFailureMessage(subject, failure as Parameters<typeof columnFailureMessage>[1]);
    expect(text).toContain(`Could not load ${subject}`);
    expect(text).not.toContain("limiting requests");
    expect(text).toContain("60 seconds");
    expect(text).toContain(`Refresh ${subject}`);
    expect(text).not.toMatch(/shortly|automatically/);
  });

  it("presents collection failures in the context of the blocked load", () => {
    type Failure = Parameters<typeof columnFailureMessage>[1];

    expect(columnFailureMessage("projects", {
      status: "authentication-failure",
      title: "Credential expired"
    } as Failure)).toBe("Could not load projects. Credential expired");
    expect(columnFailureMessage("results", {
      status: "response-too-large",
      message: "The response exceeded the client limit."
    } as Failure)).toBe(
      "Could not load results. The response exceeded the client limit."
    );
    expect(columnFailureMessage("providers", {
      status: "aggregation-conflict"
    } as Failure)).toContain("Refresh providers");
    expect(columnFailureMessage("attempts", {
      status: "error",
      cause: "malformed-response"
    } as Failure)).toContain("Refresh attempts");
    expect(columnFailureMessage("jobs", {
      status: "invalid",
      message: "Refresh jobs before loading more."
    } as Failure)).toBe(
      "Could not load jobs. Refresh jobs before loading more."
    );
  });

  it("composes the live columns, their commands, and horizontal motion", async () => {
    stubFileTransfer();
    const project = projectRef("project:alpha");
    const undescribedProject = projectRef(`project:${"x".repeat(40)}`);
    const analysis = analysisKindRef("reference");
    const job = requireJobRef(
      "column workspace test Job",
      "job:00000000000000000000000000000001"
    );
    const createdJob = requireJobRef(
      "created column workspace test Job",
      "job:00000000000000000000000000000002"
    );
    const provider = providerRef("provider:reference");
    const historicalSelectedProvider = providerRef(
      "provider:historical-selection"
    );
    const attempt = executionAttemptRef(
      `execution_attempt:sha256:${"a".repeat(64)}`
    );
    const failedAttempt = executionAttemptRef(
      `execution_attempt:sha256:${"c".repeat(64)}`
    );
    const progressAttempt = executionAttemptRef(
      `execution_attempt:sha256:${"d".repeat(64)}`
    );
    const result = analysisResultRef(
      `analysis_result:sha256:${"b".repeat(64)}`
    );
    const resultSchemaId = "nmrpeak.structure_candidates.result.v1";
    const principal = principalRef("principal:demo-user");
    const rememberedPrincipal = principalRef("principal:remembered-user");
    const projectScope = {
      apiOrigin: "https://api.example.test",
      credentialRevision: 1,
      principalRef: principal,
      projectRef: project
    };
    const jobScope = { ...projectScope, jobRef: job };
    const jobFacts = jobSnapshot({
      submitterRef: principal,
      jobRef: job,
      projectRef: project,
      description: requireJobDescription(
        "column workspace Job description",
        "Reference job"
      ),
      analysisKindRef: analysis,
      state: "open"
    });
    const jobListResponse = {
      schemaId: "fixture",
      projectRef: project,
      jobs: [jobFacts],
      nextCursor: null
    };
    const providerDirectoryState = {
      status: "success" as const,
      ...projectScope,
      analysisKindRef: analysis,
      providers: [{
        providerRef: provider,
        displayName: "Reference provider",
        providerDescription: "Provider description",
        offeringDescription: "Reference offering",
        lastHelloAt: "2026-08-21T10:00:00Z"
      }],
      cursorHistory: [],
      nextCursor: null,
      httpStatus: 200 as const
    };
    const createdJobFacts = jobSnapshot({
      submitterRef: principal,
      jobRef: createdJob,
      projectRef: project,
      description: requireJobDescription(
        "created column workspace Job description",
        "Created reference job"
      ),
      analysisKindRef: analysis,
      state: "open"
    });
    const selectProject = vi.fn();
    const selectAnalysisKind = vi.fn();
    const selectJob = vi.fn();
    const refreshProjects = vi.fn();
    const continueProjects = vi.fn();
    const refreshAnalysisKinds = vi.fn();
    const continueAnalysisKinds = vi.fn();
    const refreshJobs = vi.fn();
    const continueJobs = vi.fn();
    const refreshProviders = vi.fn();
    const continueProviders = vi.fn();
    const refreshAttempts = vi.fn();
    const continueAttempts = vi.fn();
    const refreshResults = vi.fn();
    const continueResults = vi.fn();
    const refreshJobDetails = vi.fn();
    const saveJobDescription = vi.fn();
    const updateJobState = vi.fn();
    const discardJobStateUpdate = vi.fn();
    const deleteJob = vi.fn();
    const startNewJob = vi.fn();
    const startFromSelectedJob = vi.fn(() => true);
    const discardJobDraft = vi.fn(() => true);
    const readCommittedJob = vi.fn(() => true);
    const beginProviderEdit = vi.fn();
    const beginProviderEditForJobAnalysis = vi.fn(() => true);
    const toggleProvider = vi.fn();
    const applyProviderEdit = vi.fn();
    const discardProviderEdit = vi.fn();
    const writeText = vi.fn(() => new Promise<void>(() => undefined));
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText }
    });
    const snapshot = {
      uploads: { status: "idle" },
      selectedUpload: { status: "idle" },
      uploadDownload: { status: "idle" },
      uploadDescription: { status: "idle" },
      uploadTransfer: { status: "idle" },
      uploadDeletion: { status: "idle" },
      apiOrigin: "https://api.example.test",
      notifications: [],
      identity: {
        contextKey: "credential-a",
        credential: {
          principalRef: principal,
          credentialId: "credential:user:key:v1:346822938c16feb5f9ac2abf931f6d48bf70e46f3f36c9a67f150a16e71660c9",
          publicKeyFingerprint: "sha256:fixture",
          ignoredDocumentKeys: []
        },
        rememberedCredentials: [{
          principalRef: rememberedPrincipal,
          credentialId: "credential:user:key:v1:c5bee3a8e59e0d7c0b8970f886981e6385a15ea290c1db3b2f03ab67442b276e",
          publicKeyFingerprint: "sha256:remembered-fixture",
          ignoredDocumentKeys: []
        }],
        importWorkflow: { status: "closed" },
        persistence: { status: "session-only" },
        credentialChangeLocked: false,
        credentialLockedBySignedMutation: false,
      },
      signingReadiness: "ready",
      projectScope: {
        currentScope: projectScope,
        projectDiscovery: {
          status: "success",
          ...projectScope,
          projects: [
            { projectRef: project, description: "Reference project" },
            { projectRef: undescribedProject, description: "   " }
          ],
          cursorHistory: [],
          nextCursor: null,
          httpStatus: 200
        },
        analysisKindDiscovery: {
          status: "success",
          ...projectScope,
          analysisKinds: [{ analysisKindRef: analysis, name: "Reference analysis" }],
          cursorHistory: [],
          nextCursor: null,
          httpStatus: 200
        },
        selectedProjectRef: project,
        selectedAnalysisKindRef: analysis,
        projectSelectionLocked: false,
        analysisKindSelectionDisabled: false,
        analysisKindReadDisabled: false,
        frozenRecoveryProjectRef: null
      },
      analysisProvider: {
        currentScope: { ...projectScope, analysisKindRef: analysis },
        state: providerDirectoryState
      },
      jobCreate: {
        workflow: {
          tag: "editing",
          draft: {
            identity: null,
            analysisKindSelection: { ref: analysis },
            description: "",
            specification: ""
          }
        } satisfies WorkspaceSnapshot["jobCreate"]["workflow"],
        retry: { status: "unavailable" },
        start: { status: "ready" }
      },
      jobList: {
        state: {
          status: "success",
          ...projectScope,
          response: jobListResponse,
          cursorHistory: [],
          httpStatus: 200
        },
        items: jobListResponse.jobs,
        selectionDisabled: false
      },
      jobScoped: {
        uploadSet: { view: { status: "idle" }, recovery: null },
        manualReadStatus: "ready",
        selectedJob: {
          ...selectJobSnapshot(projectScope, jobFacts),
          specification: "Reference analysis input"
        },
        currentJobScope: jobScope,
        selectedJobRead: { status: "idle" },
        descriptionUpdate: { status: "idle" },
        descriptionTarget: null,
        descriptionUpdateBlocked: false,
        deletion: { status: "idle" },
        stateUpdate: { status: "idle" },
        providerSelection: {
          workflow: {
            status: "ready",
            scope: jobScope,
            currentProviderRefs: [provider]
          },
          recovery: null
        },
        cancellation: {
          state: { status: "idle" },
          target: undefined,
          confirmationAllowed: false,
          retryBlock: null,
          observation: undefined,
          currentApiOrigin: projectScope.apiOrigin,
          currentPrincipalRef: principal
        },
        executionAttempts: {
          status: "success",
          ...jobScope,
          attempts: [
            {
              executionAttemptRef: attempt,
              providerRef: provider,
              state: "succeeded",
              startedAt: "2026-08-21T10:00:00Z",
              updatedAt: "2026-08-21T10:01:00Z",
              providerCondition: null
            },
            {
              executionAttemptRef: failedAttempt,
              providerRef: provider,
              state: "failed",
              startedAt: "2026-08-21T10:02:00Z",
              updatedAt: "2026-08-21T10:03:00Z",
              providerCondition: null,
              providerFailure: {
                code: "input_rejected",
                message: "Input does not contain the required spectra."
              }
            },
            {
              executionAttemptRef: progressAttempt,
              providerRef: provider,
              state: "in_progress",
              startedAt: "2026-08-21T10:04:00Z",
              updatedAt: "2026-08-21T10:05:00Z",
              providerCondition: {
                code: "capacity_wait",
                observedAt: "2026-08-21T10:04:30Z"
              }
            }
          ],
          cursorHistory: [],
          nextCursor: null
        },
        analysisResults: {
          list: {
            status: "success",
            ...jobScope,
            results: [{
              analysisResultRef: result,
              executionAttemptRef: attempt,
              providerRef: provider,
              resultSchemaId,
              resultFingerprint: "sha256:fixture",
              resultByteLength: 42,
              createdAt: "2026-08-21T10:02:00Z"
            }],
            cursorHistory: [],
            nextCursor: null
          },
        }
      }
    } as unknown as WorkspaceSnapshot;
    const loadProjectsForCredential = vi.fn(() => true);
    const beginReplacement = vi.fn();
    const dismissNotification = vi.fn();
    const beginUploadEdit = vi.fn(() => true);
    const commands = {
      projectUsage: { controller: createProjectUsageController(), refresh: vi.fn() },
      resources: {
        projects: refreshResource(refreshProjects), kinds: refreshResource(refreshAnalysisKinds),
        providers: refreshResource(refreshProviders), jobs: refreshResource(refreshJobs),
        jobDetails: refreshResource(() => refreshJobDetails(snapshot.jobScoped.selectedJob)),
        uploads: refreshResource(vi.fn()), uploadDetails: refreshResource(vi.fn()),
        providerSelection: refreshResource(vi.fn()), attempts: refreshResource(refreshAttempts), results: refreshResource(refreshResults)
      },
      jobUploadSet: { read: vi.fn(), beginEdit: beginUploadEdit, save: vi.fn(), cancelEdit: vi.fn(), attach: vi.fn(), detach: vi.fn(), restore: vi.fn(), discardRecovery: vi.fn() },
      uploads: { read: vi.fn() },
      uploadDescription: { save: vi.fn(), discard: vi.fn(), interrupt: vi.fn() },
      uploadDownload: { start: vi.fn(), cancel: vi.fn() },
      selectedUpload: { select: vi.fn(), refresh: vi.fn() },
      uploadDeletion: { start: vi.fn(), retry: vi.fn(), interrupt: vi.fn(), discard: vi.fn() },
      uploadTransfer: { start: vi.fn(), retry: vi.fn(), retryAfterDiagnosis: vi.fn(), discard: vi.fn() },
      notifications: { dismiss: dismissNotification, reportIssue: vi.fn() },
      identity: {
        beginReplacement,
        forget: vi.fn(),
        loadProjectsForCredential
      },
      projectScope: {
        refreshProjects,
        continueProjects,
        refreshAnalysisKinds,
        continueAnalysisKinds,
        refreshAnalysisKindsPreservingProviderEdit: refreshAnalysisKinds,
        selectProject,
        selectAnalysisKind,
        selectAnalysisKindPreservingProviderEdit: selectAnalysisKind
      },
      analysisProvider: {
        refresh: refreshProviders,
        continue: continueProviders
      },
      jobList: {
        refresh: refreshJobs,
        continue: continueJobs,
        select: selectJob
      },
      jobCreate: {
        activateDraft: vi.fn(),
        editDescription: vi.fn(),
        editSpecification: vi.fn(),
        retry: vi.fn(),
        cancelPreparation: vi.fn(),
        stopWaiting: vi.fn(),
        startNew: startNewJob,
        startFromSelected: startFromSelectedJob,
        discardDraft: discardJobDraft,
        readCommitted: readCommittedJob,
        submit: vi.fn()
      },
      selectedJob: {
        saveDescription: saveJobDescription,
        cancelPreparation: vi.fn(),
        pauseRecovery: vi.fn(),
        resumeRecovery: vi.fn(),
        discardRecovery: vi.fn(),
        readSpecification: vi.fn(),
        refresh: refreshJobDetails
      },
      stateUpdate: {
        update: updateJobState,
        cancelPreparation: vi.fn(),
        stopWaiting: vi.fn(),
        discard: discardJobStateUpdate
      },
      deletion: {
        delete: deleteJob,
        retry: vi.fn(),
        cancelPreparation: vi.fn(),
        stopWaiting: vi.fn(),
        discardRecovery: vi.fn()
      },
      providerSelection: {
        read: vi.fn(),
        beginEdit: beginProviderEdit,
        beginEditForJobAnalysis: beginProviderEditForJobAnalysis,
        toggle: toggleProvider,
        clear: vi.fn(),
        preview: vi.fn(),
        cancel: vi.fn(),
        confirm: vi.fn(),
        applyEdit: applyProviderEdit,
        discardEdit: discardProviderEdit
      },
      executionAttempts: {
        refresh: refreshAttempts,
        continue: continueAttempts
      },
      analysisResults: {
        refresh: refreshResults,
        continue: continueResults
      }
    } as unknown as WorkspaceCommands;

    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get")
      .mockImplementation(function (this: HTMLElement) {
        return this.textContent === "Reference offering" ||
            this.textContent === "Input does not contain the required spectra."
          ? 512
          : 0;
      });
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get")
      .mockImplementation(function (this: HTMLElement) {
        return this.textContent === "Reference offering" ||
            this.textContent === "Input does not contain the required spectra."
          ? 48
          : 0;
      });
    if (snapshot.jobCreate.workflow.tag !== "editing") {
      throw new Error("Expected an editable Job draft.");
    }
    const retainedDraft = {
      ...snapshot,
      jobCreate: {
        ...snapshot.jobCreate,
        workflow: {
          ...snapshot.jobCreate.workflow,
          draft: {
            ...snapshot.jobCreate.workflow.draft,
            description: "Retained draft",
            specification: "Retained analysis input"
          }
        }
      }
    } satisfies WorkspaceSnapshot;
    const retainedView = render(
      <ColumnWorkspaceView snapshot={retainedDraft} commands={commands} />
    );
    const submission = screen.getByRole("button", { name: "Select Job submission" });
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "New from this" }).disabled).toBe(true);
    fireEvent.click(submission);
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", {
      name: "New Job description"
    }).value).toBe("Retained draft");
    fireEvent.click(screen.getByRole("button", { name: "Select Reference job" }));
    expect(screen.getByRole("button", { name: "Select Job submission" })).toBeTruthy();
    retainedView.rerender(<ColumnWorkspaceView snapshot={{
      ...retainedDraft,
      identity: { ...retainedDraft.identity, contextKey: "credential-b" },
      jobCreate: {
        ...retainedDraft.jobCreate,
        workflow: {
          ...retainedDraft.jobCreate.workflow,
          draft: { ...retainedDraft.jobCreate.workflow.draft, analysisKindSelection: { ref: null } }
        }
      }
    }} commands={commands} />);
    fireEvent.click(screen.getByRole("button", { name: "Select Job submission" }));
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", {
      name: "New Job description"
    }).value).toBe("Retained draft");
    retainedView.rerender(<ColumnWorkspaceView snapshot={snapshot} commands={commands} />);
    expect(screen.queryByRole("button", { name: "Select Job submission" })).toBeNull();
    retainedView.unmount();

    const uploadDescriptionScope = snapshot.projectScope.currentScope!;
    const firstUploadRef = `upload:sha256:${"a".repeat(64)}` as import("../../../src/api/upload-metadata").UploadRef;
    const secondUploadRef = `upload:sha256:${"b".repeat(64)}` as import("../../../src/api/upload-metadata").UploadRef;
    const uploadSnapshot = (uploadRef: typeof firstUploadRef, description: string) => ({
      ...snapshot,
      selectedUpload: {
        status: "success" as const,
        target: { scope: uploadDescriptionScope, uploadRef },
        upload: {
          uploadRef, projectRef: uploadDescriptionScope.projectRef,
          creatorRef: uploadDescriptionScope.principalRef, description,
          byteLength: 3, createdAt: "2026-09-09T00:00:00Z", contentHash: null, finalizedAt: null
        }
      }
    });
    const firstUpload = uploadSnapshot(firstUploadRef, "First Upload");
    const secondUpload = uploadSnapshot(secondUploadRef, "Second Upload");
    const uploadDescriptionView = render(
      <ColumnWorkspaceView snapshot={firstUpload} commands={commands} />
    );
    fireEvent.change(screen.getByRole("textbox", { name: "Upload description" }), {
      target: { value: "Unsent first Upload" }
    });
    uploadDescriptionView.rerender(<ColumnWorkspaceView snapshot={secondUpload} commands={commands} />);
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Upload description" }).value)
      .toBe("Second Upload");
    fireEvent.change(screen.getByRole("textbox", { name: "Upload description" }), {
      target: { value: "Unsent second Upload" }
    });
    uploadDescriptionView.rerender(<ColumnWorkspaceView snapshot={firstUpload} commands={commands} />);
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Upload description" }).value)
      .toBe("Unsent first Upload");
    const renewedDescriptionScope = { ...uploadDescriptionScope, credentialRevision: 3 };
    uploadDescriptionView.rerender(<ColumnWorkspaceView snapshot={{
      ...firstUpload,
      identity: { ...firstUpload.identity, contextKey: "credential-renewed" },
      projectScope: { ...firstUpload.projectScope, currentScope: renewedDescriptionScope },
      selectedUpload: { ...firstUpload.selectedUpload, target: { scope: renewedDescriptionScope, uploadRef: firstUploadRef } }
    }} commands={commands} />);
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Upload description" }).value)
      .toBe("Unsent first Upload");
    uploadDescriptionView.rerender(<ColumnWorkspaceView snapshot={secondUpload} commands={commands} />);
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Upload description" }).value)
      .toBe("Unsent second Upload");
    const otherPrincipalScope = { ...uploadDescriptionScope, principalRef: rememberedPrincipal, credentialRevision: 2 };
    const isolatedScopes = [otherPrincipalScope,
      { ...uploadDescriptionScope, projectRef: projectRef("project:other") },
      { ...uploadDescriptionScope, apiOrigin: "https://other.example.test" }];
    for (const scope of isolatedScopes) {
      uploadDescriptionView.rerender(<ColumnWorkspaceView snapshot={{
        ...firstUpload,
        identity: { ...firstUpload.identity, contextKey: JSON.stringify(scope) },
        projectScope: { ...firstUpload.projectScope, currentScope: scope },
        selectedUpload: { ...firstUpload.selectedUpload, target: { scope, uploadRef: firstUploadRef },
          upload: { ...firstUpload.selectedUpload.upload, projectRef: scope.projectRef } }
      }} commands={commands} />);
      expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Upload description" }).value)
        .toBe("First Upload");
    }
    uploadDescriptionView.rerender(<ColumnWorkspaceView snapshot={firstUpload} commands={commands} />);
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Upload description" }).value)
      .toBe("Unsent first Upload");
    expect(commands.uploadDescription.save).not.toHaveBeenCalled();
    uploadDescriptionView.unmount();

    const descriptionView = render(
      <ColumnWorkspaceView snapshot={snapshot} commands={commands} />
    );
    fireEvent.change(screen.getByRole("textbox", { name: "Job description" }), {
      target: { value: "Unsent first Job" }
    });
    const otherJobFacts = {
      ...jobFacts,
      jobRef: createdJob,
      description: requireJobDescription("other Job", "Other Job")
    };
    const otherJob = {
      ...snapshot,
      jobScoped: {
        ...snapshot.jobScoped,
        selectedJob: { ...selectJobSnapshot(projectScope, otherJobFacts)!, specification: testJobSpecification("Other input") },
        currentJobScope: { ...projectScope, jobRef: createdJob }
      }
    } satisfies WorkspaceSnapshot;
    descriptionView.rerender(<ColumnWorkspaceView snapshot={otherJob} commands={commands} />);
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Job description" }).value)
      .toBe("Other Job");
    fireEvent.change(screen.getByRole("textbox", { name: "Job description" }), {
      target: { value: "Unsent second Job" }
    });
    descriptionView.rerender(<ColumnWorkspaceView snapshot={snapshot} commands={commands} />);
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Job description" }).value)
      .toBe("Unsent first Job");
    descriptionView.rerender(<ColumnWorkspaceView snapshot={{
      ...snapshot,
      identity: { ...snapshot.identity, contextKey: "credential-renewed" },
      projectScope: { ...snapshot.projectScope, currentScope: renewedDescriptionScope },
      jobScoped: {
        ...snapshot.jobScoped,
        selectedJob: { ...selectJobSnapshot(renewedDescriptionScope, jobFacts)!, specification: testJobSpecification("Reference analysis input") },
        currentJobScope: { ...renewedDescriptionScope, jobRef: job }
      }
    }} commands={commands} />);
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Job description" }).value)
      .toBe("Unsent first Job");
    descriptionView.rerender(<ColumnWorkspaceView snapshot={otherJob} commands={commands} />);
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Job description" }).value)
      .toBe("Unsent second Job");
    for (const scope of isolatedScopes) {
      descriptionView.rerender(<ColumnWorkspaceView snapshot={{
        ...snapshot,
        identity: { ...snapshot.identity, contextKey: JSON.stringify(scope) },
        projectScope: { ...snapshot.projectScope, currentScope: scope },
        jobScoped: {
          ...snapshot.jobScoped,
          selectedJob: { ...selectJobSnapshot(scope, { ...jobFacts, projectRef: scope.projectRef })!, specification: testJobSpecification("Reference analysis input") },
          currentJobScope: { ...scope, jobRef: job }
        }
      }} commands={commands} />);
      expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Job description" }).value)
        .toBe("Reference job");
    }
    descriptionView.rerender(<ColumnWorkspaceView snapshot={snapshot} commands={commands} />);
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Job description" }).value)
      .toBe("Unsent first Job");
    expect(saveJobDescription).not.toHaveBeenCalled();
    descriptionView.unmount();

    const scopedUploadView = render(
      <ColumnWorkspaceView snapshot={snapshot} commands={commands} />
    );
    fireEvent.click(screen.getByRole("button", { name: "Add upload" }));
    fireEvent.change(screen.getByLabelText("Choose file to upload"), {
      target: { files: [new File(["spectrum"], "draft.zip")] }
    });
    fireEvent.change(screen.getByRole("textbox", { name: "New Upload description" }), {
      target: { value: "Unsent spectrum" }
    });
    await waitFor(() => expect(screen.getByText("draft.zip")).toBeTruthy());
    const otherProject = { ...snapshot.projectScope.currentScope!, projectRef: projectRef("project:other") };
    scopedUploadView.rerender(<ColumnWorkspaceView snapshot={{
      ...snapshot,
      projectScope: { ...snapshot.projectScope, currentScope: otherProject }
    }} commands={commands} />);
    fireEvent.click(screen.getByRole("button", { name: "Select Upload submission" }));
    expect(screen.getByText("draft.zip")).toBeTruthy();
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "New Upload description" }).value)
      .toBe("Unsent spectrum");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Upload file" }).disabled).toBe(true);
    fireEvent.submit(screen.getByRole("button", { name: "Upload file" }).closest("form")!);
    expect(commands.uploadTransfer.start).not.toHaveBeenCalled();
    scopedUploadView.rerender(<ColumnWorkspaceView snapshot={{
      ...snapshot,
      identity: { ...snapshot.identity, contextKey: "credential-b", credential: {
        ...snapshot.identity.credential!, principalRef: rememberedPrincipal
      } }
    }} commands={commands} />);
    fireEvent.click(screen.getByRole("button", { name: "Select Upload submission" }));
    const hiddenUploadForm = scopedUploadView.container.querySelector("form[hidden]");
    expect(hiddenUploadForm).not.toBeNull();
    fireEvent.submit(hiddenUploadForm!);
    expect(commands.uploadTransfer.start).not.toHaveBeenCalled();
    scopedUploadView.rerender(<ColumnWorkspaceView snapshot={{
      ...snapshot,
      identity: { ...snapshot.identity, contextKey: "credential-b", credential: {
        ...snapshot.identity.credential!, principalRef: rememberedPrincipal
      } },
      projectScope: { ...snapshot.projectScope, currentScope: otherPrincipalScope }
    }} commands={commands} />);
    fireEvent.click(screen.getByRole("button", { name: "Select Upload submission" }));
    expect(screen.getByText("draft.zip").closest("form")?.hidden).toBe(true);
    expect(screen.queryByRole("textbox", { name: "New Upload description" })).toBeNull();
    expect(commands.uploadTransfer.start).not.toHaveBeenCalled();
    scopedUploadView.rerender(<ColumnWorkspaceView snapshot={{
      ...snapshot,
      apiOrigin: "https://other.example.test",
      identity: { ...snapshot.identity, contextKey: "other-api" },
      projectScope: { ...snapshot.projectScope, currentScope: {
        ...snapshot.projectScope.currentScope!, apiOrigin: "https://other.example.test"
      } }
    }} commands={commands} />);
    fireEvent.click(screen.getByRole("button", { name: "Select Upload submission" }));
    expect(screen.getByText("draft.zip").closest("form")?.hidden).toBe(true);
    expect(commands.uploadTransfer.start).not.toHaveBeenCalled();
    const renewedScope = { ...snapshot.projectScope.currentScope!, credentialRevision: 3 };
    scopedUploadView.rerender(<ColumnWorkspaceView snapshot={{
      ...snapshot,
      identity: { ...snapshot.identity, contextKey: "credential-renewed" },
      projectScope: { ...snapshot.projectScope, currentScope: renewedScope }
    }} commands={commands} />);
    fireEvent.click(screen.getByRole("button", { name: "Select Upload submission" }));
    expect(screen.getByText("draft.zip")).toBeTruthy();
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "New Upload description" }).value)
      .toBe("Unsent spectrum");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Upload file" }).disabled).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Upload file" }));
    expect(commands.uploadTransfer.start).toHaveBeenCalledWith(
      renewedScope, expect.any(File), "Unsent spectrum"
    );
    vi.mocked(commands.uploadTransfer.start).mockClear();
    scopedUploadView.unmount();

    let finishPreparation: ((file: File) => void) | undefined;
    vi.mocked(archiveUpload).mockImplementationOnce(() => new Promise((resolve) => { finishPreparation = resolve; }));
    const preparingView = render(<ColumnWorkspaceView snapshot={snapshot} commands={commands} />);
    fireEvent.click(screen.getByRole("button", { name: "Add upload" }));
    const preparingFile = new File(["spectrum"], "preparing.zip");
    fireEvent.change(screen.getByLabelText("Choose file to upload"), {
      target: { files: [preparingFile] }
    });
    expect(finishPreparation).toBeDefined();
    preparingView.rerender(<ColumnWorkspaceView snapshot={{
      ...snapshot, projectScope: { ...snapshot.projectScope, currentScope: otherProject }
    }} commands={commands} />);
    await act(async () => { finishPreparation!(preparingFile); });
    fireEvent.click(screen.getByRole("button", { name: "Select Upload submission" }));
    expect(screen.getByText("preparing.zip")).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Upload file" }).disabled).toBe(true);
    preparingView.rerender(<ColumnWorkspaceView snapshot={snapshot} commands={commands} />);
    fireEvent.click(screen.getByRole("button", { name: "Select Upload submission" }));
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Upload file" }).disabled).toBe(false);
    preparingView.unmount();

    const view = render(
      <ColumnWorkspaceView snapshot={snapshot} commands={commands} />
    );
    const uploads = within(screen.getByRole("region", { name: "Uploads" }));
    const uploadDetails = within(screen.getByRole("region", { name: "Upload details" }));
    const addUpload = uploads.getByRole<HTMLButtonElement>("button", { name: "Add upload" });
    expect(uploadDetails.queryByLabelText("Choose file to upload")).toBeNull();
    fireEvent.click(addUpload);
    expect(addUpload.disabled).toBe(true);
    fireEvent.change(uploadDetails.getByLabelText("Choose file to upload"), {
      target: { files: [new File(["spectrum"], "spectrum.zip")] }
    });
    fireEvent.change(uploadDetails.getByRole("textbox", { name: "New Upload description" }), { target: { value: "Local description" } });
    await waitFor(() => expect(uploadDetails.getByRole<HTMLButtonElement>("button", { name: "Upload file" }).disabled).toBe(false));
    const uploadScope = snapshot.projectScope.currentScope!;
    const uploadRef = `upload:sha256:${"a".repeat(64)}` as import("../../../src/api/upload-metadata").UploadRef;
    view.rerender(<ColumnWorkspaceView snapshot={{ ...snapshot, selectedUpload: {
      status: "success", target: { scope: uploadScope, uploadRef }, upload: {
        uploadRef, projectRef: uploadScope.projectRef, creatorRef: uploadScope.principalRef,
        description: "Existing Upload", byteLength: 3, createdAt: "2026-09-09T00:00:00Z",
        contentHash: null, finalizedAt: null
      }
    } }} commands={commands} />);
    expect(uploadDetails.getByRole<HTMLButtonElement>("button", { name: "Refresh Upload details" }).disabled).toBe(true);
    const selectedUploadCard = uploads.getByRole("button", { name: `Show Upload ${uploadRef}` });
    expect(selectedUploadCard.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(selectedUploadCard);
    expect(selectedUploadCard.getAttribute("aria-pressed")).toBe("true");
    expect(commands.selectedUpload.select).not.toHaveBeenCalled();
    expect(uploadDetails.getByRole<HTMLButtonElement>("button", { name: "Refresh Upload details" }).disabled).toBe(false);
    expect(uploadDetails.queryByRole("button", { name: "Upload file" })).toBeNull();
    fireEvent.click(uploads.getByRole("button", { name: "Select Upload submission" }));
    expect(selectedUploadCard.getAttribute("aria-pressed")).toBe("false");
    expect(uploadDetails.getByRole<HTMLTextAreaElement>("textbox", { name: "New Upload description" }).value).toBe("Local description");
    expect(uploadDetails.getByRole<HTMLButtonElement>("button", { name: "Upload file" }).disabled).toBe(false);
    fireEvent.click(uploadDetails.getByRole("button", { name: "Cancel" }));
    expect(uploadDetails.queryByLabelText("Choose file to upload")).toBeNull();
    expect(addUpload.disabled).toBe(false);
    fireEvent.click(addUpload);
    expect(uploadDetails.getByLabelText<HTMLInputElement>("Choose file to upload").files).toHaveLength(0);
    expect(uploadDetails.getByRole<HTMLTextAreaElement>("textbox", { name: "New Upload description" }).value).toBe("");
    expect(uploadDetails.getByRole<HTMLButtonElement>("button", { name: "Upload file" }).disabled).toBe(true);
    expect(commands.uploadTransfer.start).not.toHaveBeenCalled();
    fireEvent.click(uploadDetails.getByRole("button", { name: "Cancel" }));
    view.rerender(<ColumnWorkspaceView
      snapshot={{
        ...snapshot,
        notifications: [{
          id: "job-cancelled",
          message: "Job cancelled.",
          tone: "success"
        }]
      }}
      commands={commands}
    />);
    const notificationHost = screen.getByRole("region", {
      name: "Notifications"
    });
    expect(within(notificationHost).getByText("Job cancelled.")).toBeTruthy();
    expectSymbolButtonsToExplainThemselves(view.container);
    fireEvent.click(within(notificationHost).getByRole("button", {
      name: "Dismiss notification: Job cancelled."
    }));
    expect(dismissNotification).toHaveBeenCalledWith("job-cancelled");
    view.rerender(<ColumnWorkspaceView snapshot={snapshot} commands={commands} />);
    const renderJobScoped = (
      override: Partial<WorkspaceSnapshot["jobScoped"]>
    ) => view.rerender(<ColumnWorkspaceView
      snapshot={{
        ...snapshot,
        jobScoped: { ...snapshot.jobScoped, ...override }
      }}
      commands={commands}
    />);
    const renderStateUpdate = (
      state: WorkspaceSnapshot["jobScoped"]["stateUpdate"],
      selectedJob = snapshot.jobScoped.selectedJob
    ) => {
      const currentJobScope = selectedJob === undefined
        ? undefined
        : {
            ...selectedJob.target.scope,
            jobRef: selectedJob.target.selection
          };
      renderJobScoped({ selectedJob, currentJobScope, stateUpdate: state });
    };

    expect(screen.getAllByRole("heading", { level: 2 }).map((heading) =>
      heading.textContent
    )).toEqual(Object.values(WORKSPACE_COLUMN_DEFINITIONS).map(
      ({ title }) => title
    ));
    for (const { description, title } of Object.values(
      WORKSPACE_COLUMN_DEFINITIONS
    )) {
      const column = screen.getByRole("region", { name: title });
      const information = within(column).getByRole("img", {
        name: `About ${title}`
      });
      const tooltip = document.getElementById(
        information.getAttribute("aria-describedby") ?? ""
      );
      expect(tooltip?.getAttribute("role")).toBe("tooltip");
      expect(tooltip?.textContent).toBe(description);
    }
    loadProjectsForCredential.mockClear();
    selectProject.mockClear();
    selectAnalysisKind.mockClear();
    selectJob.mockClear();
    beginProviderEditForJobAnalysis.mockClear();

    const columnBodies = Array.from(
      view.container.querySelectorAll<HTMLElement>(".column-workspace__body")
    );
    columnBodies.forEach((body) => {
      body.scrollTop = 30;
    });
    const credentialChangedSnapshot = {
      ...snapshot,
      identity: { ...snapshot.identity, contextKey: "credential-b" }
    } satisfies WorkspaceSnapshot;
    view.rerender(<ColumnWorkspaceView
      snapshot={credentialChangedSnapshot}
      commands={commands}
    />);
    expect(columnBodies[0]?.scrollTop).toBe(30);
    expect(columnBodies.slice(1).every((body) => body.scrollTop === 0)).toBe(true);
    view.rerender(<ColumnWorkspaceView snapshot={snapshot} commands={commands} />);
    const projectsColumn = screen.getByRole("region", { name: "Projects" });
    expect(within(projectsColumn).getByText("Reference project")).toBeTruthy();
    expect(within(projectsColumn).getByText(project)).toBeTruthy();
    expect(within(projectsColumn).getByLabelText(undescribedProject).textContent)
      .toContain("…");
    expect(within(projectsColumn).getByRole("button", {
      name: "Copy Project reference"
    })).toBeTruthy();
    const jobDetails = screen.getByRole("region", { name: "Job details" });
    const descriptionEditor = within(jobDetails).getByRole("textbox", {
      name: "Job description"
    });
    fireEvent.change(descriptionEditor, {
      target: { value: "Revised reference job" }
    });
    expect(within(jobDetails).getByRole<HTMLButtonElement>("button", {
      name: "New from this"
    }).disabled).toBe(true);
    const saveDescription = within(jobDetails).getByRole("button", {
      name: "Save description"
    });
    const resetDescription = within(jobDetails).getByRole("button", {
      name: "Reset to saved description"
    });
    expect(saveDescription.classList.contains(
      "symbol-button"
    )).toBe(true);
    expect(resetDescription.parentElement).toBe(saveDescription.parentElement);
    fireEvent.click(saveDescription);
    expect(saveJobDescription).toHaveBeenCalledWith(
      snapshot.jobScoped.selectedJob,
      snapshot.jobScoped.descriptionUpdate,
      "Revised reference job"
    );
    fireEvent.click(resetDescription);
    const providerSelectionRegion = within(jobDetails).getByRole("region", {
      name: "Job providers"
    });
    const analysisInputRegion = within(jobDetails).getByRole("region", {
      name: "Analysis input"
    });
    const uploadSelectionRegion = within(jobDetails).getByRole("region", { name: "Job uploads" });
    expect(analysisInputRegion.nextElementSibling).toBe(uploadSelectionRegion);
    expect(uploadSelectionRegion.nextElementSibling).toBe(providerSelectionRegion);
    const newFromSelected = within(jobDetails).getByRole<HTMLButtonElement>("button", {
      name: "New from this"
    });
    expect(newFromSelected.disabled).toBe(false);
    fireEvent.click(newFromSelected);
    expect(startFromSelectedJob).toHaveBeenCalledWith(
      snapshot.jobCreate.workflow,
      snapshot.jobScoped.selectedJob
    );
    const submissionCard = screen.getByRole("button", {
      name: "Select Job submission"
    }).closest("article");
    if (submissionCard === null) throw new Error("Missing Job submission card.");
    const selectedAnalysisCard = screen.getByRole("button", {
      name: "Select Reference analysis"
    }).closest("article");
    const draftDescriptionCard = within(jobDetails).getByRole("textbox", {
      name: "New Job description"
    }).closest("article");
    const draftAnalysisInputCard = within(jobDetails).getByRole("region", {
      name: "Analysis input"
    });
    if (
      selectedAnalysisCard === null ||
      draftDescriptionCard === null ||
      draftAnalysisInputCard === null
    ) throw new Error("Missing an Analysis-colored draft Job card.");
    const draftAnalysisBackground = selectedAnalysisCard.style.backgroundColor;
    expect(draftAnalysisBackground).not.toBe("");
    expect(submissionCard.style.backgroundColor).toBe(draftAnalysisBackground);
    expect(draftDescriptionCard.style.backgroundColor)
      .toBe(draftAnalysisBackground);
    expect((draftAnalysisInputCard as HTMLElement).style.backgroundColor)
      .toBe(draftAnalysisBackground);
    fireEvent.click(within(jobDetails).getByRole("button", {
      name: "Discard draft"
    }));
    fireEvent.click(within(jobDetails).getByRole("button", {
      name: "Discard draft?"
    }));
    const analysisCard = screen.getByRole("button", {
      name: "Select Reference analysis"
    });
    const refreshAnalyses = screen.getByRole("button", {
      name: "Refresh analyses"
    });
    expect((analysisCard as HTMLButtonElement).disabled).toBe(false);
    expect((refreshAnalyses as HTMLButtonElement).disabled).toBe(false);
    view.rerender(<ColumnWorkspaceView
      snapshot={{
        ...snapshot,
        projectScope: {
          ...snapshot.projectScope,
          analysisKindDiscovery: runningAnalysisKindDiscovery(
            projectScope,
            [{ analysisKindRef: analysis, name: "Reference analysis" }],
            []
          )
        }
      }}
      commands={commands}
    />);
    expect(within(within(jobDetails).getByRole("region", {
      name: "Job providers"
    })).getByRole<HTMLButtonElement>("button", {
      name: "Edit provider selection"
    }).disabled).toBe(true);
    view.rerender(<ColumnWorkspaceView snapshot={snapshot} commands={commands} />);
    view.rerender(<ColumnWorkspaceView snapshot={{ ...snapshot, jobScoped: {
      ...snapshot.jobScoped, providerSelection: { recovery: null, workflow: {
        status: "read-failed", scope: jobScope, currentProviderRefs: [provider],
        failure: { message: "The service is limiting requests. (429)" }
      } }
    } }} commands={commands} />);
    const failedProviderSelection = within(jobDetails).getByRole("region", { name: "Job providers" });
    expect(within(failedProviderSelection).getByRole("alert").textContent)
      .toContain("Could not load provider selection. The service is limiting requests. (429)");
    expect(within(failedProviderSelection).getByRole<HTMLButtonElement>("button", {
      name: "Load provider selection"
    }).disabled).toBe(false);
    view.rerender(<ColumnWorkspaceView snapshot={snapshot} commands={commands} />);
    expect(within(jobDetails).getByRole("region", { name: "Job providers" }).querySelector('[role="alert"]')).toBeNull();
    const settledProviderSelectionRegion = within(jobDetails).getByRole(
      "region",
      { name: "Job providers" }
    );
    fireEvent.click(within(settledProviderSelectionRegion).getByRole("button", {
      name: "Edit provider selection"
    }));
    expect(beginProviderEditForJobAnalysis).toHaveBeenCalledWith(
      snapshot.jobScoped.providerSelection.workflow
    );
    expect(beginProviderEdit).not.toHaveBeenCalled();
    const acceptedProviderSummary = within(jobDetails).getByRole("region", { name: "Job providers" });
    const acceptedProviderLink = within(acceptedProviderSummary).getByRole("button", { name: "Go to provider: Reference provider" });
    view.rerender(<ColumnWorkspaceView snapshot={{ ...snapshot, jobScoped: {
      ...snapshot.jobScoped, providerSelection: { recovery: null, workflow: {
        status: "reading", scope: jobScope, currentProviderRefs: [provider]
      } }
    } }} commands={commands} />);
    expect(acceptedProviderLink.isConnected).toBe(true);
    expect(within(acceptedProviderSummary).queryByRole("img", { name: "Provider selection unknown" })).toBeNull();

    const providerDraft = {
      status: "draft" as const,
      scope: jobScope,
      currentProviderRefs: [provider],
      draftProviderRefs: []
    };
    const providerDraftSnapshot = {
      ...snapshot,
      jobScoped: {
        ...snapshot.jobScoped,
        providerSelection: {
          workflow: providerDraft,
          recovery: null
        }
      }
    } satisfies WorkspaceSnapshot;
    view.rerender(<ColumnWorkspaceView
      snapshot={{
        ...providerDraftSnapshot,
        projectScope: {
          ...providerDraftSnapshot.projectScope,
          analysisKindDiscovery: {
            ...(providerDraftSnapshot.projectScope.analysisKindDiscovery as Extract<
              WorkspaceSnapshot["projectScope"]["analysisKindDiscovery"],
              { status: "success" }
            >),
            nextCursor: testAnalysisKindListCursor("a2luZA")
          }
        },
        analysisProvider: {
          ...providerDraftSnapshot.analysisProvider,
          state: {
            ...providerDirectoryState,
            nextCursor: testAnalysisProviderListCursor("a2luZA")
          }
        }
      }}
      commands={commands}
    />);
    expect(screen.getByRole<HTMLButtonElement>("button", {
      name: "Refresh providers"
    }).disabled).toBe(false);
    expect(screen.getByRole<HTMLButtonElement>("button", {
      name: "Load more providers"
    }).disabled).toBe(false);
    expect(screen.getByRole<HTMLButtonElement>("button", {
      name: "Load more analyses"
    }).disabled).toBe(false);
    view.rerender(<ColumnWorkspaceView
      snapshot={{
        ...providerDraftSnapshot,
        jobScoped: { ...providerDraftSnapshot.jobScoped, manualReadStatus: "automatic-loading" }
      }}
      commands={commands}
    />);
    expect((analysisCard as HTMLButtonElement).disabled).toBe(true);
    expect((refreshAnalyses as HTMLButtonElement).disabled).toBe(true);
    const providerCheckbox = within(screen.getByRole("region", {
      name: "Providers"
    })).getByRole("checkbox");
    const selectionProviderCard = providerCheckbox.closest("article");
    if (selectionProviderCard === null) {
      throw new Error("Missing Provider card.");
    }
    expect(within(selectionProviderCard).getAllByRole("term").map((term) =>
      term.textContent
    )).toContain("For this Job");
    expect(within(selectionProviderCard).getByText("Use this provider"))
      .toBeTruthy();
    fireEvent.click(providerCheckbox);
    expect(toggleProvider).toHaveBeenCalledWith(providerDraft, provider, true);
    fireEvent.click(within(jobDetails).getByRole("button", {
      name: "Save provider selection"
    }));
    expect(applyProviderEdit).toHaveBeenCalledWith(providerDraft);
    fireEvent.click(within(jobDetails).getByRole("button", {
      name: "Cancel provider selection edit"
    }));
    expect(discardProviderEdit).toHaveBeenCalledWith(providerDraft);
    view.rerender(<ColumnWorkspaceView
      snapshot={{
        ...snapshot,
        jobScoped: {
          ...snapshot.jobScoped,
          providerSelection: {
            workflow: {
              status: "preparing",
              scope: jobScope,
              currentProviderRefs: [provider],
              intendedProviderRefs: [],
              confirmation: "clear-all"
            },
            recovery: null
          }
        }
      }}
      commands={commands}
    />);
    const savingProviderSelection = within(jobDetails).getByRole("region", {
      name: "Job providers"
    });
    expect(within(savingProviderSelection).getByText("No providers selected."))
      .toBeTruthy();
    const savingProviderMembership = within(screen.getByRole("region", { name: "Providers" }))
      .getByRole<HTMLInputElement>("checkbox");
    expect(savingProviderMembership.checked).toBe(false);
    expect(savingProviderMembership.disabled).toBe(true);
    expect(savingProviderMembership.getAttribute("aria-busy")).toBe("true");
    expectTransientMutationControl(
      savingProviderSelection,
      "Save provider selection"
    );
    view.rerender(
      <ColumnWorkspaceView snapshot={snapshot} commands={commands} />
    );
    expect((analysisCard as HTMLButtonElement).disabled).toBe(false);
    expect((refreshAnalyses as HTMLButtonElement).disabled).toBe(false);
    const selectedJobCard = within(jobDetails).getByText("Reference job")
      .closest("article");
    if (selectedJobCard === null) throw new Error("Missing selected Job card.");
    expect(within(selectedJobCard).getAllByRole("term").map((term) =>
      term.textContent
    )).toEqual(["State", "Analysis", "Reference", "Created"]);
    expect(within(jobDetails).getByText("Reference analysis input")).toBeTruthy();
    const retainedRefreshSnapshot = {
      ...snapshot,
      jobList: {
        ...snapshot.jobList,
        state: {
          ...projectScope,
          status: "running",
          response: jobListResponse,
          cursorHistory: []
        }
      },
      jobScoped: {
        ...snapshot.jobScoped,
        selectedJob: {
          ...snapshot.jobScoped.selectedJob,
          observation: "retained"
        }
      }
    } as unknown as WorkspaceSnapshot;
    view.rerender(<ColumnWorkspaceView
      snapshot={retainedRefreshSnapshot}
      commands={commands}
    />);
    const retainedJobCard = within(jobDetails).getByText("Reference job")
      .closest("article");
    if (retainedJobCard === null) throw new Error("Missing retained Job card.");
    expect(retainedJobCard.querySelector(":scope > [role='status']")).toBeNull();
    expect(screen.getByRole("button", { name: "Refresh jobs" })
      .getAttribute("aria-busy")).toBe("true");
    expect(within(jobDetails).getByRole("button", { name: "Pause Job" })
      .getAttribute("aria-disabled")).toBe("true");
    expect(within(jobDetails).getByRole("button", { name: "Cancel Job" })
      .getAttribute("aria-disabled")).toBe("true");
    const retainedProviderEdit = within(jobDetails)
      .getByRole<HTMLButtonElement>("button", {
        name: "Edit provider selection"
      });
    expect(retainedProviderEdit.disabled).toBe(true);
    fireEvent.click(retainedProviderEdit);
    expect(beginProviderEditForJobAnalysis).toHaveBeenCalledOnce();
    expect(beginProviderEdit).not.toHaveBeenCalled();
    expect(within(jobDetails).getByRole<HTMLButtonElement>("button", {
      name: "Refresh job details"
    }).disabled).toBe(true);
    view.rerender(<ColumnWorkspaceView
      snapshot={{
        ...retainedRefreshSnapshot,
        jobScoped: {
          ...retainedRefreshSnapshot.jobScoped,
          providerSelection: { workflow: providerDraft, recovery: null }
        }
      } as unknown as WorkspaceSnapshot}
      commands={commands}
    />);
    expect(within(screen.getByRole("region", { name: "Providers" }))
      .getByRole<HTMLInputElement>("checkbox").disabled).toBe(true);
    expect(within(jobDetails).getByRole<HTMLButtonElement>("button", {
      name: "Save provider selection"
    }).disabled).toBe(true);
    expect(within(jobDetails).getByRole<HTMLButtonElement>("button", {
      name: "Cancel provider selection edit"
    }).disabled).toBe(false);
    view.rerender(<ColumnWorkspaceView
      snapshot={{
        ...retainedRefreshSnapshot,
        jobScoped: {
          ...retainedRefreshSnapshot.jobScoped,
          selectedJob: {
            ...retainedRefreshSnapshot.jobScoped.selectedJob,
            snapshot: {
              ...retainedRefreshSnapshot.jobScoped.selectedJob?.snapshot,
              state: "cancelled"
            }
          }
        }
      } as unknown as WorkspaceSnapshot}
      commands={commands}
    />);
    expect(within(jobDetails).getByRole("button", { name: "Delete Job" })
      .getAttribute("aria-disabled")).toBe("true");
    view.rerender(<ColumnWorkspaceView snapshot={snapshot} commands={commands} />);
    const moreJobDetails = within(jobDetails).getByRole("button", {
      name: "Show more of Additional Job details"
    });
    expect(moreJobDetails.getAttribute("title")).toBe(moreJobDetails.getAttribute("aria-label"));
    expect(moreJobDetails.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(moreJobDetails);
    expect(within(jobDetails).getByRole("region", { name: "Additional Job details" }).querySelectorAll("dt").length).toBe(3);
    fireEvent.click(moreJobDetails);
    const additionalJobDetails = within(jobDetails).getByRole("region", {
      name: "Additional Job details"
    });
    const lessJobDetails = within(jobDetails).getByRole("button", {
      name: "Show less of Additional Job details"
    });
    expect(lessJobDetails).toBe(moreJobDetails);
    expect(lessJobDetails.getAttribute("title")).toBe(lessJobDetails.getAttribute("aria-label"));
    expect(lessJobDetails.getAttribute("aria-expanded")).toBe("true");
    expect(lessJobDetails.getAttribute("aria-controls"))
      .toBe(additionalJobDetails.id);
    expect(additionalJobDetails.compareDocumentPosition(lessJobDetails) &
      Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(within(additionalJobDetails).getAllByRole("term").map((term) =>
      term.textContent
    )).toEqual([
      "Project",
      "Submitter",
      "Operation",
      "Request fingerprint",
      "Input fingerprint"
    ]);
    fireEvent.click(lessJobDetails);
    expect(within(jobDetails).queryByRole("region", {
      name: "Additional Job details"
    })).toBeNull();
    expect(moreJobDetails.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(moreJobDetails);
    expect(moreJobDetails.getAttribute("aria-expanded")).toBe("true");
    renderStateUpdate({ status: "idle" }, {
      ...(selectJobSnapshot(projectScope, createdJobFacts)!),
      specification: testJobSpecification("Created analysis input")
    });
    expect(within(jobDetails).getByText("Created reference job")).toBeTruthy();
    expect(within(jobDetails).queryByRole("region", { name: "Additional Job details" })).toBeNull();
    expect(within(jobDetails).getByRole("button", {
      name: "Show more of Additional Job details"
    })).toBeTruthy();
    renderStateUpdate({ status: "idle" });
    const cancellationTarget = {
      kind: "job-cancellation" as const,
      scope: projectScope,
      expectedJob: jobFacts,
      jobRef: job
    };
    const cancellable = {
      ...snapshot.jobScoped.cancellation,
      target: cancellationTarget
    };
    renderJobScoped({ cancellation: cancellable });
    const cancelJob = within(jobDetails).getByRole<HTMLButtonElement>(
      "button",
      { name: "Cancel Job" }
    );
    const cancellationActions = cancelJob.closest<HTMLElement>(
      ".column-job-lifecycle-actions"
    );
    if (cancellationActions === null) {
      throw new Error("Missing Job cancellation actions.");
    }
    renderJobScoped({
      cancellation: {
        ...cancellable,
        state: {
          status: "confirming",
          intent: { scope: projectScope, expectedJob: jobFacts, jobRef: job }
        },
        confirmationAllowed: true
      }
    });
    const confirmCancellation = within(jobDetails)
      .getByRole<HTMLButtonElement>("button", {
        name: "Confirm Job cancellation"
      });
    expect(confirmCancellation).toBe(cancelJob);
    expect(confirmCancellation.closest(".column-job-lifecycle-actions"))
      .toBe(cancellationActions);
    expect(cancellationActions.querySelector(
      '[role="alert"], [role="status"]'
    )).toBeNull();
    const cancellationAttempt = {
      actorRef: principal,
      apiOrigin: projectScope.apiOrigin,
      credentialRevision: projectScope.credentialRevision,
      projectRef: project,
      expectedJob: jobFacts,
      jobRef: job,
      resume: "initial" as const
    };
    for (const status of ["preparing", "running"] as const) {
      renderJobScoped({
        cancellation: {
          ...cancellable,
          state: { status, ...cancellationAttempt }
        }
      });
      expectInterruptionControl(
        cancellationActions,
        status === "preparing" ? "Cancel preparation" : "Stop waiting"
      );
    }
    renderStateUpdate({ status: "idle" });
    const pauseJob = within(jobDetails).getByRole<HTMLButtonElement>(
      "button",
      { name: "Pause Job" }
    );
    expect(pauseJob.querySelector('[data-status-mark="pause"] svg'))
      .toBeTruthy();
    const lifecycleActions = pauseJob.closest<HTMLElement>(
      ".column-job-lifecycle-actions"
    );
    if (lifecycleActions === null) {
      throw new Error("Missing Job lifecycle actions.");
    }
    fireEvent.click(pauseJob);
    expect(updateJobState).toHaveBeenCalledWith(snapshot.jobScoped.selectedJob);
    for (const status of ["preparing", "running"] as const) {
      renderStateUpdate({
        status,
        scope: jobScope,
        expectedJob: jobFacts,
        desiredState: "closed"
      });
      const pendingPause = within(jobDetails).getByRole<HTMLButtonElement>(
        "button",
        { name: "Pause Job" }
      );
      expect(pendingPause).toBe(pauseJob);
      expect(pendingPause.closest(".column-job-lifecycle-actions"))
        .toBe(lifecycleActions);
      expect(pendingPause.disabled).toBe(true);
      expect(pendingPause.getAttribute("aria-busy")).toBe("true");
      expect(within(within(jobDetails).getByRole("region", {
        name: "Job admission state"
      })).queryByRole("status")).toBeNull();
    }
    renderStateUpdate({
      status: "failed",
      scope: jobScope,
      message: "The Job was not paused."
    });
    const retryPause = within(jobDetails).getByRole<HTMLButtonElement>(
      "button",
      { name: "Pause Job" }
    );
    expect(within(jobDetails).queryByText("The Job was not paused."))
      .toBeNull();
    fireEvent.click(retryPause);
    expect(discardJobStateUpdate).not.toHaveBeenCalled();
    expect(updateJobState).toHaveBeenCalledTimes(2);
    renderStateUpdate({
      status: "unconfirmed",
      scope: jobScope,
      expectedJob: jobFacts,
      message: "The pause outcome is not confirmed."
    });
    const uncertainPause = within(jobDetails).getByRole<HTMLButtonElement>(
      "button",
      { name: "Pause Job" }
    );
    expect(uncertainPause).toBe(pauseJob);
    expect(uncertainPause.disabled).toBe(false);
    expect(uncertainPause.getAttribute("aria-disabled")).toBe("true");
    expect(within(jobDetails).getByRole("alert")).toBeTruthy();
    expect(within(jobDetails).getByRole("button", { name: "Refresh Job" }))
      .toBeTruthy();
    expect(within(jobDetails).getByRole("button", {
      name: "Forget unresolved Job state change"
    })).toBeTruthy();
    expect(within(within(jobDetails).getByRole("region", { name: "Job admission state" })).queryByText("?")).toBeNull();
    const closedJobFacts = { ...jobFacts, state: "closed" as const };
    renderStateUpdate({ status: "idle" }, {
      ...(selectJobSnapshot(projectScope, closedJobFacts)!),
      specification: testJobSpecification("Reference analysis input")
    });
    const resumeJob = within(jobDetails).getByRole<HTMLButtonElement>("button", {
      name: "Resume Job"
    });
    expect(resumeJob).toBe(pauseJob);
    expect(resumeJob.disabled).toBe(false);
    expect(resumeJob.querySelector('[data-status-mark="play"] svg'))
      .toBeTruthy();
    expect(within(jobDetails).queryByRole("button", { name: "Delete Job" }))
      .toBeNull();
    const cancelledJobFacts = { ...jobFacts, state: "cancelled" as const };
    const cancelledSelectedJob = {
      ...(selectJobSnapshot(projectScope, cancelledJobFacts)!),
      specification: testJobSpecification("Reference analysis input")
    };
    renderStateUpdate({ status: "idle" }, cancelledSelectedJob);
    renderJobScoped({ selectedJob: cancelledSelectedJob, currentJobScope: jobScope,
      stateUpdate: { status: "idle" }, uploadSet: { view: { status: "ready", scope: jobScope, uploadRefs: [] }, recovery: null } });
    const uploadEdit = within(jobDetails).getByRole<HTMLButtonElement>("button", { name: "Edit upload selection" });
    const providerEdit = within(jobDetails).getByRole<HTMLButtonElement>("button", { name: "Edit provider selection" });
    expect(uploadEdit.disabled).toBe(true);
    expect(providerEdit.disabled).toBe(true);
    expect(uploadEdit.title).toContain("cancelled");
    expect(providerEdit.title).toBe(uploadEdit.title);
    fireEvent.click(within(jobDetails).getByRole("button", {
      name: "Delete Job"
    }));
    fireEvent.click(within(jobDetails).getByRole("button", {
      name: "Delete Job?"
    }));
    expect(deleteJob).toHaveBeenCalledWith(cancelledSelectedJob);
    const deletionActions = within(jobDetails)
      .getByRole("button", { name: "New from this" })
      .closest<HTMLElement>(".column-job-lifecycle-actions")!;
    const deletionAttempt = {
      actorRef: principal,
      apiOrigin: projectScope.apiOrigin,
      credentialRevision: projectScope.credentialRevision,
      projectRef: project,
      jobRef: job,
      resume: "initial" as const
    };
    for (const status of ["preparing", "running"] as const) {
      renderJobScoped({
        selectedJob: cancelledSelectedJob,
        currentJobScope: jobScope,
        deletion: { status, ...deletionAttempt }
      });
      expectInterruptionControl(
        deletionActions,
        status === "preparing" ? "Cancel preparation" : "Stop waiting"
      );
    }
    view.rerender(
      <ColumnWorkspaceView
        snapshot={{
          ...snapshot,
          jobScoped: {
            ...snapshot.jobScoped,
            selectedJob: undefined,
            currentJobScope: undefined,
            deletion: {
              status: "committed",
              actorRef: principal,
              apiOrigin: projectScope.apiOrigin,
              credentialRevision: projectScope.credentialRevision,
              projectRef: project,
              jobRef: job
            }
          }
        }}
        commands={commands}
      />
    );
    expect(within(jobDetails).queryByText("Job deleted.")).toBeNull();
    expect(within(jobDetails).getByText("Job details unknown.")).toBeTruthy();
    renderStateUpdate({ status: "idle" });
    const selectedWithoutInput = selectJobSnapshot(projectScope, jobFacts)!;
    const missingInputSnapshot = {
      ...snapshot,
      jobScoped: {
        ...snapshot.jobScoped,
        selectedJob: selectedWithoutInput
      }
    } as unknown as WorkspaceSnapshot;
    view.rerender(
      <ColumnWorkspaceView snapshot={missingInputSnapshot} commands={commands} />
    );
    const analysisInput = within(jobDetails).getByRole("region", {
      name: "Analysis input"
    });
    expect(within(analysisInput).getByText("?")).toBeTruthy();
    view.rerender(
      <ColumnWorkspaceView
        snapshot={{
          ...missingInputSnapshot,
          jobScoped: {
            ...missingInputSnapshot.jobScoped,
            selectedJobRead: {
              status: "running",
              target: selectedWithoutInput.target,
              candidate: selectedWithoutInput
            }
          }
        }}
        commands={commands}
      />
    );
    expect(within(analysisInput).getByText("◌")).toBeTruthy();
    view.rerender(<ColumnWorkspaceView
      snapshot={{
        ...snapshot,
        jobScoped: {
          ...snapshot.jobScoped,
          selectedJob: undefined,
          currentJobScope: undefined,
          providerSelection: {
            workflow: { status: "idle" },
            recovery: null
          }
        }
      } as unknown as WorkspaceSnapshot}
      commands={commands}
    />);
    const providerWithoutJob = screen.getByRole("region", {
      name: "Providers"
    });
    expectProviderDirectoryOnly(
      providerWithoutJob,
      providerDirectoryState.providers
    );
    const changedUserSnapshot = {
      ...snapshot,
      projectScope: {
        ...snapshot.projectScope,
        currentScope: undefined,
        projectDiscovery: { status: "idle" },
        selectedProjectRef: null,
        selectedAnalysisKindRef: null
      },
      analysisProvider: {
        ...snapshot.analysisProvider,
        currentScope: undefined
      },
      jobList: {
        ...snapshot.jobList,
        items: []
      },
      jobScoped: {
        ...snapshot.jobScoped,
        currentJobScope: undefined
      }
    } as unknown as WorkspaceSnapshot;
    view.rerender(
      <ColumnWorkspaceView snapshot={changedUserSnapshot} commands={commands} />
    );
    for (const column of [
      "Projects",
      "Analyses",
      "Providers",
      "Jobs",
      "Job details",
      "Attempts",
      "Results"
    ]) {
      const state = within(screen.getByRole("region", { name: column }))
        .getByRole("status");
      expect(within(state).getByText("?")).toBeTruthy();
      expect(within(state).queryByText("∅")).toBeNull();
    }
    expect(within(screen.getByRole("region", { name: "Job details" }))
      .queryByRole("button", { name: "Pause Job" })).toBeNull();
    const staleJobRefresh = within(
      screen.getByRole("region", { name: "Job details" })
    ).getByRole<HTMLButtonElement>("button", {
      name: "Refresh job details"
    });
    expect(staleJobRefresh.disabled).toBe(true);
    expect(staleJobRefresh.getAttribute("aria-busy")).toBe("false");
    fireEvent.click(staleJobRefresh);
    expect(refreshJobDetails).not.toHaveBeenCalled();
    expect(within(screen.getByRole("region", { name: "Jobs" }))
      .getByRole<HTMLButtonElement>("button", { name: "Refresh jobs" })
      .disabled).toBe(true);
    view.rerender(
      <ColumnWorkspaceView snapshot={snapshot} commands={commands} />
    );
    const users = screen.getByRole("region", { name: "Credentials" });
    const activeUser = within(users).getByRole("button", {
      name: `Show projects for ${principal}`
    });
    const rememberedUser = within(users).getByRole("button", {
      name: `Show projects for ${rememberedPrincipal}`
    });
    const activeUserCard = activeUser.closest("article");
    const rememberedUserCard = rememberedUser.closest("article");
    if (activeUserCard === null || rememberedUserCard === null) {
      throw new Error("User selection is not contained by its user card.");
    }
    const viewport = screen.getByRole("main", { name: "Workspace" });
    const setPointerCapture = vi.fn();
    const animationFrames = captureAnimationFrames();
    Object.defineProperty(viewport, "setPointerCapture", {
      configurable: true,
      value: setPointerCapture
    });
    fireEvent.pointerDown(users, {
      button: 0,
      clientX: 240,
      isPrimary: true,
      pointerType: "mouse",
      pointerId: 1
    });
    expect(setPointerCapture).not.toHaveBeenCalled();
    expect(viewport.dataset.panning).toBeUndefined();
    const jitterWasNotCancelled = fireEvent.pointerMove(viewport, {
      clientX: 237,
      clientY: 2,
      buttons: 1,
      pointerId: 1
    });
    expect(jitterWasNotCancelled).toBe(true);
    expect(viewport.scrollLeft).toBe(0);
    expect(setPointerCapture).not.toHaveBeenCalled();
    expect(viewport.dataset.panning).toBeUndefined();
    const horizontalMoveWasCancelled = fireEvent.pointerMove(viewport, {
      clientX: 140,
      clientY: 0,
      buttons: 1,
      pointerId: 1
    });
    expect(horizontalMoveWasCancelled).toBe(false);
    expect(viewport.scrollLeft).toBe(100);
    expect(viewport.dataset.panning).toBe("true");
    fireEvent.pointerDown(users, {
      button: 0,
      isPrimary: false,
      pointerType: "touch",
      pointerId: 2
    });
    expect(viewport.dataset.panning).toBe("true");
    fireEvent.pointerUp(viewport, { pointerId: 1 });
    expect(viewport.dataset.panning).toBeUndefined();
    animationFrames.flush(performance.now());
    expect(viewport.scrollLeft).toBeGreaterThan(100);
    const inertialScrollLeft = viewport.scrollLeft;
    fireEvent.pointerDown(activeUserCard, {
      button: 0,
      clientX: 240,
      isPrimary: true,
      pointerType: "mouse",
      pointerId: 6
    });
    fireEvent.pointerMove(viewport, { clientX: 40, pointerId: 6 });
    expect(viewport.scrollLeft).toBe(inertialScrollLeft);
    animationFrames.flush(performance.now() + 1_000);
    expect(viewport.scrollLeft).toBe(inertialScrollLeft);
    fireEvent.pointerCancel(activeUserCard, { pointerId: 6 });
    fireEvent.pointerDown(viewport, {
      button: 0,
      clientX: 400,
      isPrimary: true,
      pointerType: "mouse",
      pointerId: 3
    });
    fireEvent.pointerMove(viewport, { clientX: 200, pointerId: 3 });
    expect(viewport.scrollLeft).toBe(inertialScrollLeft);
    expect(setPointerCapture).toHaveBeenCalledOnce();
    fireEvent.pointerDown(users, {
      button: 0,
      clientX: 240,
      clientY: 100,
      isPrimary: true,
      pointerType: "mouse",
      pointerId: 4
    });
    const verticalMoveWasNotCancelled = fireEvent.pointerMove(viewport, {
      clientX: 238,
      clientY: 140,
      buttons: 1,
      pointerId: 4
    });
    expect(verticalMoveWasNotCancelled).toBe(true);
    fireEvent.pointerMove(viewport, {
      clientX: 100,
      clientY: 140,
      buttons: 1,
      pointerId: 4
    });
    expect(viewport.scrollLeft).toBe(inertialScrollLeft);
    expect(viewport.dataset.panning).toBeUndefined();
    expect(setPointerCapture).toHaveBeenCalledOnce();
    fireEvent.pointerDown(users, {
      button: 0,
      clientX: 240,
      clientY: 100,
      isPrimary: true,
      pointerType: "mouse",
      pointerId: 5
    });
    fireEvent.pointerLeave(viewport, { pointerId: 5 });
    fireEvent.pointerMove(viewport, {
      clientX: 140,
      clientY: 100,
      buttons: 0,
      pointerId: 5
    });
    expect(viewport.scrollLeft).toBe(inertialScrollLeft);
    expect(setPointerCapture).toHaveBeenCalledOnce();
    fireEvent.pointerDown(users, {
      button: 0,
      clientX: 240,
      clientY: 100,
      isPrimary: true,
      pointerType: "touch",
      pointerId: 7
    });
    const touchMoveWasNotCancelled = fireEvent.pointerMove(viewport, {
      buttons: 1,
      clientX: 100,
      clientY: 100,
      pointerType: "touch",
      pointerId: 7
    });
    expect(touchMoveWasNotCancelled).toBe(true);
    expect(viewport.scrollLeft).toBe(inertialScrollLeft);
    expect(viewport.dataset.panning).toBeUndefined();
    expect(setPointerCapture).toHaveBeenCalledOnce();
    mockWorkspaceNavigationGeometry(viewport);
    viewport.scrollLeft = 0;
    fireEvent.click(within(activeUserCard).getByText(principal), { detail: 1 });
    animationFrames.flush(0);
    animationFrames.flush(200);
    expect(viewport.scrollLeft).toBeGreaterThan(0);
    expect(viewport.scrollLeft).toBeLessThan(288);
    const revealingScrollLeft = viewport.scrollLeft;
    fireEvent.wheel(viewport);
    animationFrames.flush(500);
    expect(viewport.scrollLeft).toBe(revealingScrollLeft);
    viewport.scrollLeft = 0;
    fireEvent.click(within(activeUserCard).getByText(principal), { detail: 1 });
    animationFrames.flush(600);
    animationFrames.flush(800);
    expect(viewport.scrollLeft).toBeGreaterThan(0);
    fireEvent.wheel(screen.getByRole("slider", { name: "Column width" }), {
      deltaY: 1
    });
    animationFrames.flush(900);
    const widthInterruptedScrollLeft = viewport.scrollLeft;
    animationFrames.flush(1_200);
    expect(viewport.scrollLeft).toBe(widthInterruptedScrollLeft);
    viewport.scrollLeft = 0;
    loadProjectsForCredential.mockClear();
    fireEvent.click(rememberedUser, { detail: 0 });
    expect(loadProjectsForCredential).toHaveBeenCalledWith(
      "credential:user:key:v1:c5bee3a8e59e0d7c0b8970f886981e6385a15ea290c1db3b2f03ab67442b276e",
      "sha256:remembered-fixture"
    );
    animationFrames.flush(700);
    animationFrames.flush(1700);
    expect(viewport.scrollLeft).toBe(0);
    const providerCard = within(screen.getByRole("region", {
      name: "Providers"
    })).getByRole("article");
    expect(within(providerCard).getByText("Reference provider")).toBeTruthy();
    expect(within(providerCard).getByText("For this Job")).toBeTruthy();
    const providerInfo = within(providerCard).getByRole("img", {
      name: "About Reference provider"
    });
    const providerTooltip = within(providerCard).getByRole("tooltip", { hidden: true });
    expect(providerInfo.tabIndex).toBe(0);
    expect(providerInfo.getAttribute("aria-describedby"))
      .toBe(providerTooltip.id);
    expect(providerTooltip.textContent).toBe("Provider description");
    expect(within(providerCard).queryByText("About")).toBeNull();
    expect(within(providerCard).getByText("Last hello")).toBeTruthy();
    expect(within(providerCard).getByRole("time").getAttribute("datetime"))
      .toBe("2026-08-21T10:00:00Z");
    const providerOffering = within(providerCard).getByText("Reference offering");
    const revealProviderOffering = within(providerCard).getByRole("button", {
      name: "Show more of Reference provider offering"
    });
    expect(revealProviderOffering.getAttribute("title")).toBe(revealProviderOffering.getAttribute("aria-label"));
    expect(revealProviderOffering.getAttribute("aria-expanded")).toBe("false");
    const offeringContentId = revealProviderOffering.getAttribute("aria-controls");
    expect(offeringContentId).toBeTruthy();
    expect(document.getElementById(offeringContentId!)?.contains(providerOffering)).toBe(true);
    const attemptsColumn = screen.getByRole("region", { name: "Attempts" });
    const succeededAttemptCard = within(attemptsColumn)
      .getByText("Succeeded").closest("article");
    if (succeededAttemptCard === null) {
      throw new Error("Missing succeeded Attempt card.");
    }
    expect(within(succeededAttemptCard).getByText("Provider")).toBeTruthy();
    expect(within(succeededAttemptCard).getByText("Updated")).toBeTruthy();
    expect(within(succeededAttemptCard).getByLabelText(attempt)).toBeTruthy();
    expect(within(succeededAttemptCard).getByText("Started")).toBeTruthy();

    const failedAttemptCard = within(attemptsColumn)
      .getByText("Failed").closest("article");
    if (failedAttemptCard === null) {
      throw new Error("Missing failed Attempt card.");
    }
    expect(within(failedAttemptCard).getByText("input_rejected")).toBeTruthy();
    expect(within(failedAttemptCard).getByText(
      "Input does not contain the required spectra."
    )).toBeTruthy();
    expect(within(failedAttemptCard).getByRole("button", {
      name: `Show more of failure message for ${failedAttempt}`
    })).toBeTruthy();

    const progressAttemptCard = within(attemptsColumn)
      .getByText("In progress").closest("article");
    if (progressAttemptCard === null) {
      throw new Error("Missing in-progress Attempt card.");
    }
    expect(within(progressAttemptCard).getByText("Condition code")).toBeTruthy();
    expect(within(progressAttemptCard).getByText("capacity_wait")).toBeTruthy();
    const progressUpdated = within(progressAttemptCard)
      .getByText("Progress updated");
    expect(progressUpdated.nextElementSibling?.querySelector("time")
      ?.getAttribute("datetime")).toBe("2026-08-21T10:04:30Z");
    const resultsColumn = screen.getByRole("region", { name: "Results" });
    const resultLink = within(resultsColumn).getByRole<HTMLAnchorElement>(
      "link",
      { name: `Open Result ${result}` }
    );
    expect(resultLink.getAttribute("href")).toBe(
      `/v1b/jobs/${job}/analysis-results/${result}` +
      "#credential=credential:user:key:v1:346822938c16feb5f9ac2abf931f6d48bf70e46f3f36c9a67f150a16e71660c9"
    );
    expect(resultLink.target).toBe("_blank");
    expect(resultLink.rel).toBe("noopener");
    expect(resultLink.draggable).toBe(false);
    const resultCard = resultLink.closest("article");
    if (resultCard === null) throw new Error("Missing linked Result card.");
    expect(within(resultLink).getByText(resultSchemaId)).toBeTruthy();
    expect(within(resultLink).getByText(provider)).toBeTruthy();
    expect(within(resultLink).getByText("42 bytes")).toBeTruthy();
    const resultDisclosure = within(resultCard).getByRole("button", {
      name: "Additional Result details"
    });
    const resultDisclosureContent = document.getElementById(
      resultDisclosure.getAttribute("aria-controls")!
    )!;
    expect(resultDisclosureContent.compareDocumentPosition(resultDisclosure) &
      Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    fireEvent.click(resultDisclosure);
    expect(resultDisclosureContent.hidden).toBe(false);
    const copyResultReference = within(resultCard).getByRole("button", {
      name: "Copy Result reference"
    });
    expect(resultLink.contains(copyResultReference)).toBe(false);
    const headerActions = [
      screen.getByRole("button", { name: "Add credential" }),
      screen.getByRole("button", { name: "Add job" }),
      ...screen.getAllByRole("button", { name: /^Refresh / })
    ];
    expect(headerActions.map((button) => button.textContent))
      .toEqual(["+", "+", "↻", "↻", "↻", "↻", "↻", "↻", "↻", "↻", "↻"]);
    expect(headerActions.every((button) => button.closest("header") !== null))
      .toBe(true);
    expect(screen.queryByRole("button", { name: /^Load more / })).toBeNull();
    const cursor = "bmV4dA";
    const paginatedSnapshot = {
      ...snapshot,
      projectScope: {
        ...snapshot.projectScope,
        projectDiscovery: {
          ...(snapshot.projectScope.projectDiscovery as Extract<
            WorkspaceSnapshot["projectScope"]["projectDiscovery"],
            { status: "success" }
          >),
          nextCursor: testProjectListCursor(cursor)
        },
        analysisKindDiscovery: {
          ...(snapshot.projectScope.analysisKindDiscovery as Extract<
            WorkspaceSnapshot["projectScope"]["analysisKindDiscovery"],
            { status: "success" }
          >),
          nextCursor: testAnalysisKindListCursor(cursor)
        }
      },
      analysisProvider: {
        ...snapshot.analysisProvider,
        state: {
          ...(snapshot.analysisProvider.state as Extract<
            WorkspaceSnapshot["analysisProvider"]["state"],
            { status: "success" }
          >),
          nextCursor: testAnalysisProviderListCursor(cursor)
        }
      },
      jobList: {
        ...snapshot.jobList,
        state: {
          ...(snapshot.jobList.state as Extract<
            WorkspaceSnapshot["jobList"]["state"],
            { status: "success" }
          >),
          response: {
            ...(snapshot.jobList.state as Extract<
              WorkspaceSnapshot["jobList"]["state"],
              { status: "success" }
            >).response,
            nextCursor: testJobListCursor(cursor)
          }
        }
      },
      jobScoped: {
        ...snapshot.jobScoped,
        executionAttempts: {
          ...(snapshot.jobScoped.executionAttempts as Extract<
            WorkspaceSnapshot["jobScoped"]["executionAttempts"],
            { status: "success" }
          >),
          nextCursor: testExecutionAttemptListCursor(cursor)
        },
        analysisResults: {
          ...snapshot.jobScoped.analysisResults,
          list: {
            ...(snapshot.jobScoped.analysisResults.list as Extract<
              WorkspaceSnapshot["jobScoped"]["analysisResults"]["list"],
              { status: "success" }
            >),
            nextCursor: testAnalysisResultListCursor(cursor)
          }
        }
      }
    } satisfies WorkspaceSnapshot;
    view.rerender(<ColumnWorkspaceView
      snapshot={paginatedSnapshot}
      commands={commands}
    />);
    const continuationButtons = [
      ["Load more projects", continueProjects],
      ["Load more analyses", continueAnalysisKinds],
      ["Load more providers", continueProviders],
      ["Load more jobs", continueJobs],
      ["Load more attempts", continueAttempts],
      ["Load more results", continueResults]
    ] as const;
    continuationButtons.forEach(([name, command]) => {
      const button = screen.getByRole("button", { name });
      expect(button.textContent).toBe("↓");
      expect(button.closest("header")).toBeNull();
      expect(button.parentElement?.classList).toContain(
        "column-workspace__content"
      );
      expect(button.nextElementSibling).toBeNull();
      fireEvent.click(button);
      expect(command).toHaveBeenCalledOnce();
    });
    view.rerender(<ColumnWorkspaceView
      snapshot={{
        ...paginatedSnapshot,
        jobScoped: {
          ...paginatedSnapshot.jobScoped,
          manualReadStatus: "automatic-loading"
        }
      }}
      commands={commands}
    />);
    for (const name of ["Load more attempts", "Load more results"]) {
      const continuation = screen.getByRole<HTMLButtonElement>("button", {
        name
      });
      expect(continuation.disabled).toBe(true);
      expect(continuation.getAttribute("aria-busy")).toBe("true");
    }
    view.rerender(<ColumnWorkspaceView
      snapshot={{
        ...paginatedSnapshot,
        jobScoped: {
          ...paginatedSnapshot.jobScoped,
          manualReadStatus: "blocked"
        }
      }}
      commands={commands}
    />);
    for (const name of ["Load more attempts", "Load more results"]) {
      const continuation = screen.getByRole<HTMLButtonElement>("button", {
        name
      });
      expect(continuation.disabled).toBe(true);
      expect(continuation.getAttribute("aria-busy")).toBe("false");
    }
    view.rerender(<ColumnWorkspaceView
      snapshot={{
        ...paginatedSnapshot,
        jobScoped: {
          ...paginatedSnapshot.jobScoped,
          descriptionUpdate: {
            status: "preparing",
            apiOrigin: jobScope.apiOrigin,
            actorRef: jobScope.principalRef,
            projectRef: jobScope.projectRef,
            jobRef: jobScope.jobRef,
            description: jobFacts.description
          }
        }
      }}
      commands={commands}
    />);
    const busyDescriptionSave = within(jobDetails).getByRole<HTMLButtonElement>(
      "button",
      { name: "Save description" }
    );
    expectTransientMutationControl(
      busyDescriptionSave.closest<HTMLElement>(
        ".description-editor"
      )!,
      "Save description"
    );
    const blockedJobContinuation = screen.getByRole<HTMLButtonElement>(
      "button",
      { name: "Load more jobs" }
    );
    expect(blockedJobContinuation.disabled).toBe(true);
    fireEvent.click(blockedJobContinuation);
    expect(continueJobs).toHaveBeenCalledOnce();
    view.rerender(<ColumnWorkspaceView
      snapshot={{
        ...snapshot,
        analysisProvider: {
          ...snapshot.analysisProvider,
          state: {
            status: "running",
            ...projectScope,
            analysisKindRef: analysis,
            providers: providerDirectoryState.providers,
            cursorHistory: [],
            loadingCursor: testAnalysisProviderListCursor(cursor),
            attempt: { kind: "analysis-provider-discovery" }
          }
        }
      }}
      commands={commands}
    />);
    const busyLoadMoreProviders = screen.getByRole<HTMLButtonElement>(
      "button",
      { name: "Load more providers" }
    );
    expect(busyLoadMoreProviders.disabled).toBe(true);
    expect(busyLoadMoreProviders.getAttribute("aria-busy")).toBe("true");
    const providerRefresh = screen.getByRole<HTMLButtonElement>("button", {
      name: "Refresh providers"
    });
    expect(providerRefresh.disabled).toBe(true);
    expect(providerRefresh.getAttribute("aria-busy")).toBe("false");
    view.rerender(
      <ColumnWorkspaceView snapshot={snapshot} commands={commands} />
    );
    const jobsColumn = screen.getByRole("region", { name: "Jobs" });
    const jobRefValue = within(jobsColumn).getByLabelText(job);
    const jobCard = jobRefValue.closest("article");
    if (jobCard === null) throw new Error("Missing selectable Job card.");
    const currentAnalysisCard = screen.getByRole("button", {
      name: "Select Reference analysis"
    }).closest("article");
    const currentProviderCard = within(screen.getByRole("region", {
      name: "Providers"
    })).getByRole("article");
    if (currentAnalysisCard === null) {
      throw new Error("Missing Analysis card.");
    }
    const analysisBackground = currentAnalysisCard.style.backgroundColor;
    const providerBackground = currentProviderCard.style.backgroundColor;
    const currentUserCard = screen.getByRole("button", {
      name: `Show projects for ${principal}`
    }).closest("article");
    const currentProjectCard = screen.getByRole("button", {
      name: `Select Project ${project}`
    }).closest("article");
    const jobDescriptionCard = within(jobDetails).getByRole("textbox", {
      name: "Job description"
    }).closest("article");
    const currentAnalysisInput = within(jobDetails).getByRole("region", {
      name: "Analysis input"
    });
    const currentJobProviders = within(jobDetails).getByRole("region", {
      name: "Job providers"
    });
    if (
      currentUserCard === null ||
      currentProjectCard === null ||
      jobDescriptionCard === null
    ) throw new Error("Missing an identified workspace card.");
    expect(analysisBackground).not.toBe("");
    expect(providerBackground).not.toBe("");
    expect(currentUserCard.style.backgroundColor).not.toBe("");
    expect(currentProjectCard.style.backgroundColor).not.toBe("");
    expect(jobCard.style.backgroundColor).toBe(analysisBackground);
    expect(jobDescriptionCard.style.backgroundColor).toBe(analysisBackground);
    expect(currentAnalysisInput.style.backgroundColor)
      .toBe(analysisBackground);
    expect(currentJobProviders.style.backgroundColor)
      .toBe(analysisBackground);
    expect(succeededAttemptCard.style.backgroundColor)
      .toBe(providerBackground);
    expect(resultCard.style.backgroundColor).toBe(providerBackground);
    const jobStatus = within(jobCard).getByRole("img", { name: "Open" });
    expect(jobStatus.querySelector('[data-status-mark="play"] svg'))
      .toBeTruthy();
    expect(jobStatus.getAttribute("title")).toBe("Open");
    expect(within(jobCard).queryByText("Open")).toBeNull();
    fireEvent.click(jobStatus);
    expect(selectJob).toHaveBeenCalledWith(job);
    selectJob.mockClear();
    fireEvent.click(within(jobCard).getByRole("button", {
      name: "Copy Job reference"
    }));
    expect(writeText).toHaveBeenCalledWith(job);
    expect(selectJob).not.toHaveBeenCalled();
    const jobSelection = within(jobCard).getByRole("button", {
      name: "Select Reference job"
    });
    expect(jobCard.getAttribute("aria-current")).toBe("true");
    fireEvent.pointerDown(jobRefValue, {
      button: 0,
      clientX: 10,
      clientY: 10,
      isPrimary: true,
      pointerId: 4
    });
    fireEvent.pointerMove(jobRefValue, {
      clientX: 20,
      clientY: 10,
      pointerId: 4
    });
    fireEvent.click(jobRefValue, { clientX: 10, clientY: 10, detail: 1 });
    expect(selectJob).not.toHaveBeenCalled();
    fireEvent.click(headerActions[0]!);
    expect(screen.queryByRole("button", { name: "Replace" })).toBeNull();
    view.rerender(
      <ColumnWorkspaceView
        snapshot={{
          ...snapshot,
          identity: {
            ...snapshot.identity,
            importWorkflow: { status: "editing", draft: "" }
          }
        }}
        commands={commands}
      />
    );
    const openAddUserButton = screen.getByRole<HTMLButtonElement>("button", {
      name: "Add credential"
    });
    expect(openAddUserButton.disabled).toBe(true);
    const listedUpload = `upload:sha256:${"e".repeat(64)}`;
    const offPageUpload = `upload:sha256:${"f".repeat(64)}`;
    if (!isUploadRef(listedUpload) || !isUploadRef(offPageUpload)) {
      throw new Error("Invalid Upload fixture reference.");
    }
    const selectedJobWithHistoricalProviderMembership = {
      ...snapshot,
      uploads: {
        status: "success" as const, scope: projectScope, consumedCursors: [],
        page: { nextCursor: null, uploads: [{
          uploadRef: listedUpload, projectRef: project, creatorRef: principal,
          description: "Shared Project spectrum", byteLength: 3,
          createdAt: "2026-09-09T00:00:00Z", finalizedAt: "2026-09-09T00:01:00Z",
          contentHash: `sha256:${"a".repeat(64)}`
        }] }
      },
      jobScoped: {
        ...snapshot.jobScoped,
        uploadSet: { view: { status: "ready" as const, scope: jobScope,
          uploadRefs: [listedUpload, offPageUpload] }, recovery: null },
        providerSelection: {
          workflow: {
            status: "ready" as const,
            scope: jobScope,
            currentProviderRefs: [provider, historicalSelectedProvider]
          },
          recovery: null
        }
      }
    } satisfies WorkspaceSnapshot;
    view.rerender(
      <ColumnWorkspaceView
        snapshot={selectedJobWithHistoricalProviderMembership}
        commands={commands}
      />
    );
    for (const editor of ["providers", "uploads"] as const) {
      const current = selectedJobWithHistoricalProviderMembership;
      const editing: WorkspaceSnapshot = { ...current, jobScoped: {
        ...current.jobScoped,
        cancellation: { ...current.jobScoped.cancellation, target: {
          kind: "job-cancellation", scope: projectScope, expectedJob: jobFacts, jobRef: job
        } },
        ...(editor === "providers" ? { providerSelection: {
          recovery: null, workflow: { status: "draft", scope: jobScope,
            currentProviderRefs: [provider], draftProviderRefs: [] }
        } } : { uploadSet: { recovery: null, view: {
          status: "editing", scope: jobScope, uploadRefs: [listedUpload, offPageUpload],
          additions: [], removals: [listedUpload]
        } } })
      } };
      view.rerender(<ColumnWorkspaceView snapshot={editing} commands={commands} />);
      for (const label of ["Add job", "New from this", "Cancel Job", "Pause Job",
        editor === "providers" ? "Edit upload selection" : "Edit provider selection"]) {
        const control = screen.getByRole<HTMLButtonElement>("button", { name: label });
        expect(control.disabled || control.getAttribute("aria-disabled") === "true", label).toBe(true);
      }
      for (const label of ["Refresh projects", "Refresh jobs", "Refresh providers", "Refresh uploads", "Refresh job details"]) {
        const control = screen.getByRole<HTMLButtonElement>("button", { name: label });
        expect(control.disabled || control.getAttribute("aria-disabled") === "true", label).toBe(false);
      }
      const cancel = within(jobDetails).getByRole("button", {
        name: editor === "providers" ? "Cancel provider selection edit" : "Cancel upload selection edit"
      });
      fireEvent.click(cancel);
      view.rerender(<ColumnWorkspaceView snapshot={current} commands={commands} />);
      expect(screen.getByRole<HTMLButtonElement>("button", { name: "Add job" }).disabled).toBe(false);
    }
    const uploadsForJob = within(screen.getByRole("region", { name: "Uploads" }));
    expect(uploadsForJob.getByLabelText(offPageUpload)).toBeTruthy();
    expect(uploadsForJob.getAllByText("For this Job")).toHaveLength(2);
    expect(within(jobDetails).getByRole("button", { name: "Edit upload selection" })).toBeTruthy();
    expect(uploadsForJob.queryByRole("button", { name: "Edit upload selection" })).toBeNull();
    const providersWithSelectedJob = screen.getByRole("region", {
      name: "Providers"
    });
    expect(within(providersWithSelectedJob).getByText(
      historicalSelectedProvider
    ))
      .toBeTruthy();
    expect(within(providersWithSelectedJob).queryAllByRole("article"))
      .toHaveLength(2);
    const addJobButton = screen.getByRole<HTMLButtonElement>("button", {
      name: "Add job"
    });
    expect(screen.queryByRole("button", {
      name: "Select Job submission"
    })).toBeNull();
    fireEvent.change(within(jobDetails).getByRole("textbox", { name: "Job description" }), {
      target: { value: "Unsent description survives creation navigation" }
    });
    fireEvent.click(addJobButton);
    expect(addJobButton.disabled).toBe(true);
    let newJobSelection = screen.getByRole("button", {
      name: "Select Job submission"
    });
    expect(newJobSelection.getAttribute("aria-pressed")).toBe("true");
    expect(uploadsForJob.getByText("Shared Project spectrum")).toBeTruthy();
    expect(uploadsForJob.queryByLabelText(offPageUpload)).toBeNull();
    expect(within(jobDetails).queryByRole("button", { name: "Edit upload selection" })).toBeNull();
    expect(uploadsForJob.queryByText("For this Job")).toBeNull();
    const providersForNewJob = screen.getByRole("region", {
      name: "Providers"
    });
    expectProviderDirectoryOnly(
      providersForNewJob,
      providerDirectoryState.providers
    );
    const draftDescription = within(jobDetails).getByRole("textbox", {
      name: "New Job description"
    });
    expect(draftDescription).toBe(document.activeElement);
    const pendingDescription: WorkspaceSnapshot = {
      ...selectedJobWithHistoricalProviderMembership,
      jobScoped: { ...selectedJobWithHistoricalProviderMembership.jobScoped,
        descriptionUpdate: { status: "unconfirmed", apiOrigin: jobScope.apiOrigin,
          actorRef: jobScope.principalRef, projectRef: jobScope.projectRef, jobRef: jobScope.jobRef,
          description: jobFacts.description, message: "Description save remains unconfirmed." }
      }
    };
    view.rerender(<ColumnWorkspaceView snapshot={pendingDescription} commands={commands} />);
    expect(within(jobDetails).getByRole("textbox", { name: "New Job description" })).toBeTruthy();
    expect(within(jobDetails).getByRole("button", { name: "Pause recovery" })).toBeTruthy();
    view.rerender(<ColumnWorkspaceView snapshot={selectedJobWithHistoricalProviderMembership} commands={commands} />);
    fireEvent.click(jobSelection);
    expect(within(jobDetails).getByRole<HTMLTextAreaElement>("textbox", {
      name: "Job description"
    }).value).toBe("Unsent description survives creation navigation");
    fireEvent.click(within(jobDetails).getByRole("button", { name: "Reset to saved description" }));
    expect(uploadsForJob.getByLabelText(offPageUpload)).toBeTruthy();
    expect(uploadsForJob.getAllByText("For this Job")).toHaveLength(2);
    expect(within(jobDetails).getByRole("button", { name: "Edit upload selection" })).toBeTruthy();
    expect(uploadsForJob.queryByRole("button", { name: "Edit upload selection" })).toBeNull();
    const providersForSelectedJob = screen.getByRole("region", {
      name: "Providers"
    });
    const historicalProviderCard = within(providersForSelectedJob)
      .getByText(historicalSelectedProvider).closest("article");
    if (historicalProviderCard === null) {
      throw new Error("Missing historical Provider card for selected Job.");
    }
    expect(within(historicalProviderCard).getByText("For this Job"))
      .toBeTruthy();
    const historicalMembership = within(historicalProviderCard).getByRole<HTMLInputElement>("checkbox");
    expect(historicalMembership.checked).toBe(true);
    expect(historicalMembership.disabled).toBe(true);
    const missingHello = within(historicalProviderCard).getByText("Last hello").nextElementSibling;
    expect(missingHello?.tagName).toBe("DD");
    expect(within(missingHello as HTMLElement).getByText("Unknown")).toBeTruthy();
    expect(within(missingHello as HTMLElement).getByTitle(
      "Provider details are not in the loaded directory."
    ).querySelector('[data-status-mark="unknown"]')).not.toBeNull();
    for (const noun of ["upload", "provider"] as const) {
      const summary = within(jobDetails).getByRole("list", { name: `Selected ${noun}s` });
      const navigationControls = within(summary).getAllByRole("button", {
        name: new RegExp(`^Go to ${noun}:`)
      });
      const destinations = Array.from(document.querySelectorAll<HTMLElement>(
        `[id^="workspace-${noun}-"]`
      ));
      expect(navigationControls).toHaveLength(destinations.length);
      for (const destination of destinations) {
        expect(destination.closest("[data-workspace-column]")?.getAttribute("data-workspace-column")).toBe(`${noun}s`);
        expect(destination.getAttribute("tabindex")).toBe("-1");
      }
    }
    expect(historicalProviderCard.querySelector("time")).toBeNull();
    expect(within(historicalProviderCard).queryByText("Not currently advertised")).toBeNull();
    expect(within(providersForSelectedJob).queryAllByRole("article"))
      .toHaveLength(2);
    expect(within(jobDetails).getByRole<HTMLButtonElement>("button", {
      name: "New from this"
    }).disabled).toBe(true);
    fireEvent.click(newJobSelection);
    selectJob.mockClear();
    fireEvent.click(within(jobDetails).getByRole("button", {
      name: "Discard draft"
    }));
    fireEvent.click(within(jobDetails).getByRole("button", {
      name: "Discard draft?"
    }));
    expect(discardJobDraft).toHaveBeenCalledWith(snapshot.jobCreate.workflow);
    expect(screen.queryByRole("button", {
      name: "Select Job submission"
    })).toBeNull();
    fireEvent.click(addJobButton);
    newJobSelection = screen.getByRole("button", {
      name: "Select Job submission"
    });
    const jobSubmissionCard = newJobSelection.closest("article");
    if (jobSubmissionCard === null) {
      throw new Error("Missing selectable Job submission card.");
    }
    expect(within(jobSubmissionCard).getByRole("img", { name: "Draft" }))
      .toBeTruthy();
    view.rerender(
      <ColumnWorkspaceView
        snapshot={{
          ...snapshot,
          jobList: {
            ...snapshot.jobList,
            state: runningJobList(projectScope, null, []),
            items: []
          }
        }}
        commands={commands}
      />
    );
    const loadingJobsColumn = screen.getByRole("region", { name: "Jobs" });
    expect(within(loadingJobsColumn).getByRole("button", {
      name: "Select Job submission"
    })).toBeTruthy();
    expect(within(loadingJobsColumn).getByRole("status").textContent)
      .toContain("Loading jobs.");
    view.rerender(
      <ColumnWorkspaceView snapshot={snapshot} commands={commands} />
    );
    const initialJobCreate = snapshot.jobCreate.workflow;
    if (initialJobCreate.tag !== "editing") {
      throw new Error("Expected editing Job-create fixture.");
    }
    const showAnalysisInputIssue = (
      reason: "empty" | "invalid-unicode",
      message: string
    ) => {
      view.rerender(<ColumnWorkspaceView
        snapshot={{
          ...snapshot,
          jobCreate: {
            ...snapshot.jobCreate,
            workflow: {
              tag: "editing",
              draft: initialJobCreate.draft,
              issue: {
                kind: "input",
                target: "analysis-input",
                reason,
                message
              }
            }
          }
        } as unknown as WorkspaceSnapshot}
        commands={commands}
      />);
      return within(jobDetails).getByRole("textbox", {
        name: "Analysis input"
      });
    };
    const emptyAnalysisInput = showAnalysisInputIssue(
      "empty",
      "Enter analysis input."
    );
    expect(emptyAnalysisInput.getAttribute("aria-invalid")).toBe("true");
    expect(emptyAnalysisInput.getAttribute("aria-describedby")).toBeNull();
    expect(within(jobDetails).queryByRole("alert")).toBeNull();
    const invalidInputMessage = "Analysis input contains an invalid character.";
    const describedAnalysisInput = showAnalysisInputIssue(
      "invalid-unicode",
      invalidInputMessage
    );
    const issueDescription = describedAnalysisInput.getAttribute(
      "aria-describedby"
    );
    expect(issueDescription).toBeNull();
    expect(within(jobDetails).queryByText(invalidInputMessage)).toBeNull();
    expect(within(jobDetails).queryByRole("alert")).toBeNull();
    const missingAnalysisSnapshot = {
      ...snapshot,
      projectScope: {
        ...snapshot.projectScope,
        selectedAnalysisKindRef: null
      },
      jobCreate: {
        ...snapshot.jobCreate,
        workflow: {
          tag: "editing",
          draft: {
            identity: null,
            analysisKindSelection: { ref: null },
            description: "",
            specification: ""
          }
        } satisfies WorkspaceSnapshot["jobCreate"]["workflow"],
        start: { status: "blocked", reason: "analysis-kind-required" }
      }
    } as unknown as WorkspaceSnapshot;
    view.rerender(
      <ColumnWorkspaceView
        snapshot={missingAnalysisSnapshot}
        commands={commands}
      />
    );
    const createJob = within(jobDetails).getByRole("button", {
      name: "Create job"
    });
    expect(createJob.getAttribute("aria-disabled")).toBe("true");
    const createDescription = createJob.getAttribute("aria-describedby");
    expect(createDescription).not.toBeNull();
    const createReason = document.getElementById(createDescription!);
    expect(createReason?.textContent).toBe("Select an analysis first.");
    expect(createReason?.getAttribute("role")).toBeNull();
    const missingAnalysisCards = [
      screen.getByRole("button", { name: "Select Job submission" })
        .closest<HTMLElement>("article"),
      within(jobDetails).getByRole("textbox", { name: "New Job description" })
        .closest<HTMLElement>("article"),
      within(jobDetails).getByRole("region", { name: "Analysis input" })
    ];
    expect(missingAnalysisCards.every((card) =>
      card?.style.backgroundColor === ""
    )).toBe(true);
    view.rerender(
      <ColumnWorkspaceView snapshot={snapshot} commands={commands} />
    );
    expect(within(screen.getByRole("region", { name: "Attempts" }))
      .queryByLabelText(attempt)).toBeNull();
    fireEvent.click(screen.getByRole("button", {
      name: "Select Reference job"
    }));
    expect(screen.getByRole("button", { name: "Select Job submission" })
      .getAttribute("aria-pressed")).toBe("false");
    expect(within(jobDetails).getByText("Reference analysis input")).toBeTruthy();
    fireEvent.click(newJobSelection);
    expect(selectJob).toHaveBeenCalledTimes(1);
    expect(within(jobDetails).getByRole("textbox", {
      name: "New Job description"
    })).toBeTruthy();
    view.rerender(<ColumnWorkspaceView
      snapshot={{
        ...snapshot,
        jobScoped: {
          ...snapshot.jobScoped,
          cancellation: {
            ...snapshot.jobScoped.cancellation,
            state: {
              status: "committed",
              httpStatus: 200,
              actorRef: principal,
              expectedJob: jobFacts,
              jobRef: job,
              apiOrigin: projectScope.apiOrigin,
              credentialRevision: projectScope.credentialRevision,
              projectRef: project,
              response: {
                schemaId: JOB_CANCELLATION_RESPONSE_SCHEMA_ID,
                job: cancelledJobFacts
              }
            }
          }
        }
      }}
      commands={commands}
    />);
    expect(within(jobDetails).queryByText(/Job cancelled/)).toBeNull();
    const committedWorkflow = {
      tag: "committed",
      jobRead: { status: "running" },
      attempt: {
        actorRef: principal,
        analysisKindSelection: { ref: analysis },
        draft: {
          identity: { operationRef: createdJobFacts.operationRef },
          analysisKindRef: analysis,
          description: createdJobFacts.description,
          specification: testJobSpecification("Reference analysis input")
        },
        projectRef: project,
        body: "{}",
        url: "https://api.example.test/v1/jobs"
      },
      httpStatus: 201,
      response: {
        schemaId: JOB_CREATE_RESPONSE_SCHEMA_ID,
        ...createdJobFacts,
        replayed: false
      }
    } satisfies Extract<WorkspaceSnapshot["jobCreate"]["workflow"], { tag: "committed" }>;
    const recoveryView = render(<ColumnWorkspaceView snapshot={{
      ...snapshot,
      jobCreate: {
        ...snapshot.jobCreate,
        workflow: {
          tag: "unconfirmed",
          attempt: {
            ...committedWorkflow.attempt,
            draft: { ...committedWorkflow.attempt.draft, description: "", specification: "" }
          },
          uncertainty: { cause: "context-changed", message: "Outcome unknown." }
        }
      }
    } as unknown as WorkspaceSnapshot} commands={commands} />);
    expect(within(recoveryView.container).getByRole("button", {
      name: "Select Job submission"
    })).toBeTruthy();
    recoveryView.rerender(<ColumnWorkspaceView snapshot={{
      ...snapshot,
      jobCreate: { ...snapshot.jobCreate, workflow: committedWorkflow }
    } as unknown as WorkspaceSnapshot} commands={commands} />);
    expect(within(recoveryView.container).getByRole("button", {
      name: "Select Job submission"
    })).toBeTruthy();
    recoveryView.rerender(<ColumnWorkspaceView snapshot={{
      ...snapshot,
      jobCreate: {
        ...snapshot.jobCreate,
        workflow: { ...committedWorkflow, jobRead: { status: "succeeded" } }
      }
    } as unknown as WorkspaceSnapshot} commands={commands} />);
    expect(within(recoveryView.container).queryByRole("button", {
      name: "Select Job submission"
    })).toBeNull();
    recoveryView.unmount();
    const committedSnapshot = {
      ...snapshot,
      projectScope: {
        ...snapshot.projectScope,
        analysisKindSelectionDisabled: false,
        analysisKindReadDisabled: true
      },
      jobCreate: {
        ...snapshot.jobCreate,
        workflow: committedWorkflow
      }
    } as unknown as WorkspaceSnapshot;
    for (const tag of ["signing", "awaiting-confirmation"] as const) {
      view.rerender(<ColumnWorkspaceView
        snapshot={{
          ...snapshot,
          jobCreate: {
            ...snapshot.jobCreate,
            workflow: {
              tag,
              attempt: committedWorkflow.attempt,
              resume: { tag: "editing" }
            }
          }
        } as unknown as WorkspaceSnapshot}
        commands={commands}
      />);
      const createControl = within(jobDetails).getByRole<HTMLButtonElement>(
        "button",
        { name: "Create job" }
      );
      expectTransientMutationControl(
        createControl.closest<HTMLElement>(".column-workspace__actions")!,
        "Create job"
      );
    }
    view.rerender(
      <ColumnWorkspaceView snapshot={committedSnapshot} commands={commands} />
    );
    expect(screen.getByRole("button", {
      name: "Select Job submission"
    })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Select Job submission" })
      .closest("article")).toBe(jobSubmissionCard);
    expect(within(jobSubmissionCard).getByRole("img", { name: "Created" }))
      .toBeTruthy();
    const committedAnalysis = screen.getByRole<HTMLButtonElement>("button", {
      name: "Select Reference analysis"
    });
    expect(committedAnalysis.disabled).toBe(false);
    expect(screen.getByRole<HTMLButtonElement>("button", {
      name: "Refresh analyses"
    }).disabled).toBe(true);
    expect(addJobButton.disabled).toBe(true);
    expect(within(jobDetails).getByRole("status").textContent)
      .toContain("Loading Job details.");
    expect(screen.getByRole("button", { name: "Refresh job details" })
      .getAttribute("aria-busy")).toBe("true");
    const failedWorkflow = {
      ...committedWorkflow,
      jobRead: { status: "failed", message: "Forbidden (403)" }
    } as const;
    view.rerender(<ColumnWorkspaceView
      snapshot={{
        ...committedSnapshot,
        jobCreate: { ...committedSnapshot.jobCreate, workflow: failedWorkflow }
      } as unknown as WorkspaceSnapshot}
      commands={commands}
    />);
    expect(within(jobDetails).getByRole("alert").textContent).toContain("Could not load the created Job’s details. Forbidden (403)");
    fireEvent.click(screen.getByRole("button", { name: "Refresh job details" }));
    expect(readCommittedJob).toHaveBeenCalledWith(failedWorkflow);
    const succeededWorkflow = {
      ...committedWorkflow,
      jobRead: { status: "succeeded" }
    } as const;
    const openedSnapshot = {
      ...committedSnapshot,
      jobCreate: {
        ...committedSnapshot.jobCreate,
        workflow: succeededWorkflow
      },
      jobList: {
        ...committedSnapshot.jobList,
        items: [createdJobFacts, ...committedSnapshot.jobList.items]
      },
      jobScoped: {
        ...snapshot.jobScoped,
        selectedJob: {
          ...selectJobSnapshot(projectScope, createdJobFacts),
          specification: "Created analysis input"
        },
        currentJobScope: { ...projectScope, jobRef: createdJob }
      }
    } as unknown as WorkspaceSnapshot;
    view.rerender(
      <ColumnWorkspaceView snapshot={openedSnapshot} commands={commands} />
    );
    expect(within(jobDetails).getByText("Created reference job")).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Jobs" })).getAllByRole(
      "button",
      { name: "Select Created reference job" }
    )).toHaveLength(1);
    expect(screen.queryByRole("button", {
      name: "Select Job submission"
    })).toBeNull();
    fireEvent.wheel(viewport);
    animationFrames.flush(1_000);
    viewport.scrollLeft = 0;
    fireEvent.click(screen.getByRole("button", { name: "Add job" }), {
      detail: 1
    });
    expect(startNewJob).toHaveBeenCalledWith(succeededWorkflow);
    animationFrames.flush(1_100);
    animationFrames.flush(2_100);
    expectWorkspaceColumnFullyVisible(viewport, "job-details");
    view.rerender(
      <ColumnWorkspaceView snapshot={snapshot} commands={commands} />
    );
    const projectSelection = screen.getByRole("button", {
      name: `Select Project ${project}`
    });
    const projectCard = projectSelection.closest("article");
    if (projectCard === null) throw new Error("Missing selectable Project card.");
    expect(within(projectCard).queryByRole("button", {
      name: "Copy Project reference"
    })).toBeNull();
    fireEvent.click(projectSelection, { detail: 1 });
    animationFrames.flush(3_300);
    animationFrames.flush(4_300);
    expectWorkspaceColumnFullyVisible(viewport, "analyses");
    fireEvent.click(screen.getByRole("button", {
      name: "Select Reference analysis"
    }), { detail: 1 });
    animationFrames.flush(4_400);
    animationFrames.flush(5_400);
    expectWorkspaceColumnFullyVisible(viewport, "providers");
    fireEvent.click(screen.getByRole("button", {
      name: "Select Reference job"
    }), { detail: 1 });
    animationFrames.flush(5_500);
    animationFrames.flush(6_500);
    expectWorkspaceColumnFullyVisible(viewport, "job-details");
    expect(within(jobDetails).getByText("Reference analysis input")).toBeTruthy();
    view.rerender(<ColumnWorkspaceView snapshot={{ ...snapshot, jobScoped: {
      ...snapshot.jobScoped, uploadSet: selectedJobWithHistoricalProviderMembership.jobScoped.uploadSet
    } }} commands={commands} />);
    for (const [label, destination, beginEdit] of [
      ["Edit provider selection", "providers", beginProviderEditForJobAnalysis],
      ["Edit upload selection", "uploads", beginUploadEdit]
    ] as const) {
      const editButton = within(jobDetails).getByRole("button", { name: label });
      viewport.scrollLeft = 1920;
      vi.mocked(beginEdit).mockReturnValueOnce(false);
      fireEvent.click(editButton, { detail: 1 });
      animationFrames.flush(6_600);
      animationFrames.flush(7_600);
      expect(viewport.scrollLeft).toBe(1920);
      fireEvent.click(editButton, { detail: 0 });
      animationFrames.flush(6_600);
      animationFrames.flush(7_600);
      expect(viewport.scrollLeft).toBe(1920);
      const preference = screen.getByRole("button", { name: "Automatically reveal relevant columns" });
      fireEvent.click(preference);
      fireEvent.click(editButton, { detail: 1 });
      animationFrames.flush(6_600);
      animationFrames.flush(7_600);
      expect(viewport.scrollLeft).toBe(1920);
      fireEvent.click(preference);
      fireEvent.click(editButton, { detail: 1 });
      animationFrames.flush(6_600);
      animationFrames.flush(7_600);
      expectWorkspaceColumnFullyVisible(viewport, destination);
    }
    view.rerender(<ColumnWorkspaceView snapshot={snapshot} commands={commands} />);
    const automaticColumnReveal = screen.getByRole("button", {
      name: "Automatically reveal relevant columns"
    });
    fireEvent.click(automaticColumnReveal);
    viewport.scrollLeft = 0;
    selectProject.mockClear();
    fireEvent.click(projectSelection, { detail: 1 });
    animationFrames.flush(7_700);
    animationFrames.flush(8_700);
    expect(selectProject).toHaveBeenCalledWith(project);
    expect(viewport.scrollLeft).toBe(0);
    fireEvent.click(automaticColumnReveal);
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: true })));
    fireEvent.click(projectSelection, { detail: 1 });
    animationFrames.flush(8_800);
    expectWorkspaceColumnFullyVisible(viewport, "analyses");
    fireEvent.click(screen.getByRole("button", { name: "Refresh projects" }));
    fireEvent.click(screen.getByRole("button", { name: "Refresh analyses" }));
    fireEvent.click(screen.getByRole("button", { name: "Refresh jobs" }));
    fireEvent.click(screen.getByRole("button", { name: "Refresh job details" }));
    fireEvent.click(screen.getByRole("button", { name: "Refresh providers" }));
    fireEvent.click(screen.getByRole("button", { name: "Refresh attempts" }));
    fireEvent.click(screen.getByRole("button", { name: "Refresh results" }));

    expect(selectProject).toHaveBeenCalledWith(project);
    expect(beginReplacement).toHaveBeenCalledOnce();
    expect(selectAnalysisKind).toHaveBeenCalledWith(analysis);
    expect(selectJob).toHaveBeenCalledWith(job);
    expect(refreshProjects).toHaveBeenCalledOnce();
    expect(refreshAnalysisKinds).toHaveBeenCalledOnce();
    expect(refreshJobs).toHaveBeenCalledOnce();
    expect(refreshJobDetails).toHaveBeenCalledWith(
      snapshot.jobScoped.selectedJob
    );
    expect(refreshProviders).toHaveBeenCalledOnce();
    expect(refreshAttempts).toHaveBeenCalledOnce();
    expect(refreshResults).toHaveBeenCalledOnce();
    Object.values(commands.resources).forEach(resource => resource.stop());
    view.rerender(<ColumnWorkspaceView
      snapshot={{
        ...snapshot,
        jobScoped: {
          ...snapshot.jobScoped,
          manualReadStatus: "automatic-loading"
        }
      }}
      commands={commands}
    />);
    for (const name of [
      "Refresh job details",
      "Refresh attempts",
      "Refresh results"
    ]) {
      const refresh = screen.getByRole<HTMLButtonElement>("button", { name });
      expect(refresh.disabled).toBe(true);
      expect(refresh.getAttribute("aria-busy")).toBe("true");
    }
    view.rerender(<ColumnWorkspaceView
      snapshot={{
        ...snapshot,
        jobScoped: {
          ...snapshot.jobScoped,
          manualReadStatus: "blocked"
        }
      }}
      commands={commands}
    />);
    for (const name of [
      "Refresh job details",
      "Refresh attempts",
      "Refresh results"
    ]) {
      const refresh = screen.getByRole<HTMLButtonElement>("button", { name });
      expect(refresh.disabled).toBe(true);
      expect(refresh.getAttribute("aria-busy")).toBe("false");
    }
    Object.values(commands.resources).forEach(resource => resource.stop());
    view.rerender(<ColumnWorkspaceView
      snapshot={{
        ...snapshot,
        jobScoped: {
          ...snapshot.jobScoped,
          manualReadStatus: "automatic-loading",
          providerSelection: {
            ...snapshot.jobScoped.providerSelection,
            recovery: {
              status: "unconfirmed",
              scope: { ...jobScope, jobRef: createdJob },
              intendedProviderRefs: [provider],
              outcome: { message: "Another Job update is unconfirmed." }
            }
          }
        }
      }}
      commands={commands}
    />);
    const blockedProviderEdit = within(jobDetails).getByRole<
      HTMLButtonElement
    >("button", { name: "Edit provider selection" });
    expect(blockedProviderEdit.disabled).toBe(true);
    expect(blockedProviderEdit.getAttribute("aria-busy")).toBe("false");
    expect(within(jobDetails).getByText("Another Job update is unconfirmed.")).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Providers" })).queryByText("Selection unconfirmed")).toBeNull();
    view.rerender(<ColumnWorkspaceView snapshot={{ ...snapshot, jobScoped: {
      ...snapshot.jobScoped, providerSelection: { ...snapshot.jobScoped.providerSelection,
        recovery: { status: "unconfirmed", scope: jobScope, intendedProviderRefs: [provider],
          outcome: { message: "This provider update may have been saved." } }
      }
    } }} commands={commands} />);
    fireEvent.click(screen.getByRole("button", { name: "Add job" }));
    expect(within(jobDetails).getByText("This provider update may have been saved.")).toBeTruthy();
    expect(within(jobDetails).queryByRole("button", { name: "Load provider selection" })).toBeNull();
    expectProviderDirectoryOnly(screen.getByRole("region", { name: "Providers" }), providerDirectoryState.providers);
    fireEvent.click(within(jobDetails).getByRole("button", { name: "Discard draft" }));
    fireEvent.click(within(jobDetails).getByRole("button", { name: "Discard draft?" }));
    fireEvent.click(jobSelection);

    const emptySnapshot = {
      ...snapshot,
      projectScope: {
        ...snapshot.projectScope,
        projectDiscovery: {
          ...snapshot.projectScope.projectDiscovery,
          projects: []
        },
        analysisKindDiscovery: {
          ...snapshot.projectScope.analysisKindDiscovery,
          analysisKinds: []
        }
      },
      analysisProvider: {
        ...snapshot.analysisProvider,
        state: { ...snapshot.analysisProvider.state, providers: [] }
      },
      jobList: {
        ...snapshot.jobList,
        items: [],
        state: {
          ...snapshot.jobList.state,
          response: {
            schemaId: "fixture",
            projectRef: project,
            jobs: [],
            nextCursor: null
          }
        }
      },
      jobScoped: {
        ...snapshot.jobScoped,
        providerSelection: {
          workflow: {
            status: "ready",
            scope: jobScope,
            currentProviderRefs: []
          },
          recovery: null
        },
        executionAttempts: {
          ...snapshot.jobScoped.executionAttempts,
          attempts: []
        },
        analysisResults: {
          ...snapshot.jobScoped.analysisResults,
          list: {
            ...snapshot.jobScoped.analysisResults.list,
            results: []
          }
        }
      }
    } as unknown as WorkspaceSnapshot;
    view.rerender(
      <ColumnWorkspaceView snapshot={emptySnapshot} commands={commands} />
    );
    for (const column of [
      "Projects",
      "Analyses",
      "Providers",
      "Jobs",
      "Attempts",
      "Results"
    ]) {
      const emptyState = within(
        screen.getByRole("region", { name: column })
      ).getByRole("status");
      expect(within(emptyState).getByText("∅")).toBeTruthy();
    }
    const loadingResultsSnapshot = {
      ...emptySnapshot,
      jobScoped: {
        ...emptySnapshot.jobScoped,
        manualReadStatus: "blocked",
        analysisResults: {
          ...emptySnapshot.jobScoped.analysisResults,
          list: runningAnalysisResultList(jobScope, [], [])
        }
      }
    } as unknown as WorkspaceSnapshot;
    view.rerender(
      <ColumnWorkspaceView
        snapshot={loadingResultsSnapshot}
        commands={commands}
      />
    );
    const loadingResults = screen.getByRole("region", { name: "Results" });
    const loadingResultsStatus = within(loadingResults).getByRole("status");
    expect(within(loadingResultsStatus).getByText("Loading results.")).toBeTruthy();
    expect(within(loadingResultsStatus).getByText("◌").getAttribute("aria-hidden"))
      .toBe("true");
    const resultsRefresh = within(loadingResults).getByRole<HTMLButtonElement>(
      "button",
      { name: "Refresh results" }
    );
    expect(resultsRefresh.getAttribute("aria-busy")).toBe("true");
    expect(resultsRefresh.disabled).toBe(true);

    view.rerender(
      <ColumnWorkspaceView
        snapshot={{ ...snapshot, signingReadiness: "https-required" }}
        commands={commands}
      />
    );
    const currentUsers = screen.getByRole("region", { name: "Credentials" });
    expect(within(currentUsers).getByRole<HTMLButtonElement>("button", {
      name: `Show projects for ${principal}`
    }).disabled).toBe(false);
    expect(within(currentUsers).getByRole<HTMLButtonElement>("button", {
      name: `Show projects for ${rememberedPrincipal}`
    }).disabled).toBe(true);
  }, 30_000);
});

function captureAnimationFrames() {
  let nextHandle = 1;
  const callbacks = new Map<number, FrameRequestCallback>();
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    const handle = nextHandle;
    nextHandle += 1;
    callbacks.set(handle, callback);
    return handle;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation((handle) => {
    callbacks.delete(handle);
  });
  return {
    flush(frameTime: number): void {
      const scheduled = Array.from(callbacks.values());
      callbacks.clear();
      scheduled.forEach((callback) => callback(frameTime));
    }
  };
}

function mockWorkspaceNavigationGeometry(viewport: HTMLElement): void {
  Object.defineProperties(viewport, {
    clientWidth: { configurable: true, value: 384 },
    scrollWidth: { configurable: true, value: 2560 },
    scrollLeft: { configurable: true, value: 0, writable: true }
  });
  vi.spyOn(viewport, "getBoundingClientRect")
    .mockImplementation(() => workspaceTestRect(0, 384));
  Array.from(
    viewport.querySelectorAll<HTMLElement>("[data-workspace-column]")
  ).forEach((column, index) => {
    vi.spyOn(column, "getBoundingClientRect").mockImplementation(() => {
      const left = index * 320 - viewport.scrollLeft;
      return workspaceTestRect(left, left + 320);
    });
  });
}

function expectWorkspaceColumnFullyVisible(
  viewport: HTMLElement,
  columnId: string
): void {
  const column = viewport.querySelector<HTMLElement>(
    `[data-workspace-column="${columnId}"]`
  );
  if (column === null) throw new Error(`Missing ${columnId} column.`);
  const viewportRect = viewport.getBoundingClientRect();
  const columnRect = column.getBoundingClientRect();
  expect(columnRect.left).toBeGreaterThanOrEqual(viewportRect.left);
  expect(columnRect.right).toBeLessThanOrEqual(
    viewportRect.left + viewport.clientWidth
  );
}

function workspaceTestRect(left: number, right: number): DOMRect {
  return {
    bottom: 800,
    height: 800,
    left,
    right,
    top: 0,
    width: right - left,
    x: left,
    y: 0,
    toJSON: () => ({})
  };
}

function expectSymbolButtonsToExplainThemselves(container: HTMLElement): void {
  const symbolButtons = container.querySelectorAll<HTMLButtonElement>(
    "button.symbol-button"
  );
  expect(symbolButtons.length).toBeGreaterThan(0);
  symbolButtons.forEach((button) => {
    expect(button.title).not.toBe("");
    expect(button.getAttribute("aria-label")).not.toBe("");
  });
}
