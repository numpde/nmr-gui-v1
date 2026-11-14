// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseJobCreateBody, JOB_CREATE_RESPONSE_SCHEMA_ID } from "../../../src/api/job-create";
import { PROJECT_LIST_RESPONSE_SCHEMA_ID } from "../../../src/api/project-list";
import { ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID } from "../../../src/api/analysis-kind-list";
import { JOB_LIST_RESPONSE_SCHEMA_ID, type JobListResult } from "../../../src/api/job-list";
import { JOB_READ_RESPONSE_SCHEMA_ID, type JobReadResult } from "../../../src/api/job-read";
import { JOB_DESCRIPTION_UPDATE_RESPONSE_SCHEMA_ID } from "../../../src/api/job-description-update";
import { JOB_CANCELLATION_RESPONSE_SCHEMA_ID } from "../../../src/api/job-cancellation";
import { JOB_STATE_UPDATE_RESPONSE_SCHEMA_ID } from "../../../src/api/job-state-update";
import { buildResultViewerHref } from "../../../src/features/result-viewer/result-viewer-route";
import { isResultSchemaId } from "../../../src/api/result-schema-id";
import { parseJobExecutionAttemptListRequestUrl } from "../../../src/api/job-execution-attempt-list";
import { JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID, parseJobAnalysisResultListRequestUrl } from "../../../src/api/job-analysis-result-list";
import { parseJobReadRequestUrl } from "../../../src/api/job-read";
import { jobSpecificationFingerprint } from "../../../src/api/job-specification";
import { requireJobDescription } from "../../../src/api/job-description";
import { requireOperationRef } from "../../../src/api/operation-ref";
import { requireJobRef } from "../../../src/api/job-ref";
import type { WorkspacePorts } from "../../../src/features/workspace/workspace-ports";
import { testWorkspacePorts } from "../helpers/workspace-ports";
import { renderObservedWorkspace } from "../helpers/observed-workspace";
import { jobSnapshot } from "../helpers/job-snapshot";
import { testJobSpecification } from "../helpers/job-specification";
import { CLIENT_SIGNING_JSON } from "../helpers/client-signing-credential";
import { projectRef, analysisResultRef, executionAttemptRef, providerRef } from "../helpers/public-api-refs";

beforeEach(() => localStorage.setItem("nmr-gui:welcome-shown-at", String(Date.now())));

const PRINCIPAL = "principal:user:test-user";
const specification = testJobSpecification("Integration fixture input");
afterEach(() => { cleanup(); localStorage.clear(); vi.restoreAllMocks(); });

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((complete) => { resolve = complete; });
  return { promise, resolve };
}
function listed(jobs = [jobSnapshot()]): JobListResult {
  return { status: "success", httpStatus: 200, response: {
    schemaId: JOB_LIST_RESPONSE_SCHEMA_ID, projectRef: projectRef("project:alpha"), jobs, nextCursor: null
  } };
}
async function fixture() {
  const job = jobSnapshot({ specificationFingerprint: await jobSpecificationFingerprint(specification) });
  const read: JobReadResult = { status: "success", httpStatus: 200,
    response: { schemaId: JOB_READ_RESPONSE_SCHEMA_ID, job, specification } };
  const ports = {
    runJobList: vi.fn<WorkspacePorts["runJobList"]>(async () => listed([job])),
    runJobRead: vi.fn(async () => read),
    runAnalysisProviderList: vi.fn(async () => ({ status: "success", httpStatus: 200,
      response: { providers: [], nextCursor: null } } as const)),
    runJobProviderSelectionRead: vi.fn(async () => ({ status: "success", httpStatus: 200,
      response: { providerRefs: [] } } as const)),
    runJobAnalysisResultList: vi.fn<WorkspacePorts["runJobAnalysisResultList"]>(async (request) => ({
      status: "success", httpStatus: 200, response: { schemaId: JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID,
        jobRef: parseJobAnalysisResultListRequestUrl(request.signedRequest.url).jobRef, results: [], nextCursor: null }
    })),
    runJobExecutionAttemptList: vi.fn(async () => ({ status: "success", httpStatus: 200,
      response: { attempts: [], nextCursor: null } } as const))
  } satisfies Partial<WorkspacePorts>;
  return { job, read, ports };
}
async function importCredential(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByLabelText("Use a credential"));
  await user.paste(CLIENT_SIGNING_JSON);
  await screen.findByRole("button", { name: `Show projects for ${PRINCIPAL}` });
}
async function selectProject(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: `Show projects for ${PRINCIPAL}` }));
  await user.click(await screen.findByRole("button", { name: "Select Project project:alpha" }));
}
async function prepareCreation(user: ReturnType<typeof userEvent.setup>) {
  await selectProject(user);
  await user.click(await screen.findByRole("button", { name: "Select NMR" }));
  await user.click(screen.getByRole("button", { name: "Add job" }));
  fireEvent.change(screen.getByLabelText("New Job description"), { target: { value: "Created fixture" } });
  fireEvent.change(screen.getByRole("textbox", { name: "Analysis input" }), { target: { value: specification } });
}

describe("current Workspace composition", () => {
  it("filters Jobs locally without changing selection, other columns or the submission draft", async () => {
    const user = userEvent.setup();
    const { job, ports } = await fixture();
    const view = renderObservedWorkspace(ports);
    await importCredential(user);
    await selectProject(user);
    await user.click(await screen.findByRole("button", { name: `Select ${job.description}` }));
    await waitFor(() => expect(view.current.snapshot.jobScoped.selectedJob?.observation).toBe("current"));
    await user.click(screen.getByRole("button", { name: "Add job" }));
    fireEvent.change(screen.getByLabelText("New Job description"), { target: { value: "Keep my draft" } });
    const reads = ports.runJobList.mock.calls.length;
    const jobs = within(screen.getByRole("region", { name: "Jobs" }));
    const uploads = within(screen.getByRole("region", { name: "Uploads" }));
    const jobInput = jobs.getByRole<HTMLInputElement>("combobox", { name: "Filter" });
    const uploadInput = uploads.getByRole<HTMLInputElement>("combobox", { name: "Filter" });
    fireEvent.change(uploadInput, { target: { value: "spectrum" } });
    fireEvent.change(jobInput, { target: { value: "does-not-match" } });
    expect(screen.queryByRole("button", { name: `Select ${job.description}` })).toBeNull();
    expect(screen.getByRole("button", { name: "Select Job submission" })).toBeDefined();
    expect(view.current.snapshot.jobScoped.selectedJob?.target.selection).toBe(job.jobRef);
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "New Job description" }).value).toBe("Keep my draft");
    expect(uploadInput.value).toBe("spectrum");
    fireEvent.click(jobs.getByRole("button", { name: "Clear filter" }));
    expect(screen.getByRole("button", { name: `Select ${job.description}` })).toBeDefined();
    expect(ports.runJobList).toHaveBeenCalledTimes(reads);
  });

  it.each(["details", "providers", "uploads", "attempts", "results"] as const)(
    "a pending %s read leaves independent refreshes available and dispatchable",
    async (pendingResource) => {
      const user = userEvent.setup();
      const { job, ports } = await fixture();
      const gate = deferred<void>();
      let hold = false;
      const base = testWorkspacePorts();
      const reads = {
        details: vi.fn<WorkspacePorts["runJobRead"]>(async () => {
          if (hold && pendingResource === "details") await gate.promise;
          return ports.runJobRead();
        }),
        providers: vi.fn<WorkspacePorts["runJobProviderSelectionRead"]>(async () => {
          if (hold && pendingResource === "providers") await gate.promise;
          return ports.runJobProviderSelectionRead();
        }),
        uploads: vi.fn<WorkspacePorts["runJobUploadSetRead"]>(async (request) => {
          if (hold && pendingResource === "uploads") await gate.promise;
          return base.runJobUploadSetRead(request);
        }),
        attempts: vi.fn<WorkspacePorts["runJobExecutionAttemptList"]>(async () => {
          if (hold && pendingResource === "attempts") await gate.promise;
          return ports.runJobExecutionAttemptList();
        }),
        results: vi.fn<WorkspacePorts["runJobAnalysisResultList"]>(async (request) => {
          if (hold && pendingResource === "results") await gate.promise;
          return ports.runJobAnalysisResultList(request);
        })
      };
      const view = renderObservedWorkspace({ ...ports,
        runJobRead: reads.details, runJobProviderSelectionRead: reads.providers,
        runJobUploadSetRead: reads.uploads, runJobExecutionAttemptList: reads.attempts,
        runJobAnalysisResultList: reads.results });
      await importCredential(user);
      await selectProject(user);
      act(() => view.current.commands.jobList.select(job.jobRef));
      await waitFor(() => {
        expect(view.current.snapshot.jobScoped.selectedJob?.observation).toBe("current");
        expect(view.current.snapshot.jobScoped.providerSelection.workflow.status).toBe("ready");
        expect(view.current.snapshot.jobScoped.uploadSet.view.status).toBe("ready");
        expect(view.current.snapshot.jobScoped.executionAttempts.status).toBe("success");
        expect(view.current.snapshot.jobScoped.analysisResults.list.status).toBe("success");
      });
      const refresh = {
        details: () => view.current.commands.selectedJob.refresh(view.current.snapshot.jobScoped.selectedJob!),
        providers: () => view.current.commands.providerSelection.read(),
        uploads: () => view.current.commands.jobUploadSet.read(view.current.snapshot.jobScoped.selectedJob!),
        attempts: () => view.current.commands.executionAttempts.refresh(),
        results: () => view.current.commands.analysisResults.refresh()
      };
      const counts = Object.fromEntries(Object.entries(reads).map(([resource, read]) => [resource, read.mock.calls.length]));
      hold = true;
      act(() => { refresh[pendingResource](); });
      try {
        await waitFor(() => expect(reads[pendingResource]).toHaveBeenCalledTimes(counts[pendingResource]! + 1));
        act(() => { refresh[pendingResource](); });
        expect(reads[pendingResource]).toHaveBeenCalledTimes(counts[pendingResource]! + 1);
        for (const resource of ["details", "attempts", "results"] as const) {
          if (resource === pendingResource) continue;
          const button = screen.getByRole<HTMLButtonElement>("button", { name: `Refresh ${resource === "details" ? "job details" : resource}` });
          expect(button.disabled).toBe(false);
          expect(button.getAttribute("aria-busy")).toBe("false");
        }
        act(() => {
          for (const resource of ["providers", "uploads", "attempts", "results"] as const) {
            if (resource !== pendingResource) refresh[resource]();
          }
        });
        await waitFor(() => {
          for (const resource of ["providers", "uploads", "attempts", "results"] as const) {
            if (resource !== pendingResource) expect(reads[resource].mock.calls.length).toBeGreaterThan(counts[resource]!);
          }
        });
        expect(reads[pendingResource]).toHaveBeenCalledTimes(counts[pendingResource]! + 1);
      } finally {
        await act(async () => gate.resolve());
      }
    }
  );

  it("imports without signing or reading, and cancelling a replacement preserves authority", async () => {
    const user = userEvent.setup();
    const base = testWorkspacePorts();
    const signSigningMaterial = vi.fn(base.signSigningMaterial);
    const runProjectList = vi.fn(base.runProjectList);
    const view = renderObservedWorkspace({ signSigningMaterial, runProjectList });
    await importCredential(user);
    const credential = view.current.snapshot.identity.credential;
    expect(signSigningMaterial).not.toHaveBeenCalled();
    expect(runProjectList).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Add credential" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(view.current.snapshot.identity.credential).toEqual(credential);
    await selectProject(user);
    expect(runProjectList).toHaveBeenCalledOnce();
    expect(signSigningMaterial).toHaveBeenCalled();
  });

  it("follows complete singleton discoveries from credential activation through authoritative Job details", async () => {
    const user = userEvent.setup();
    const { job, ports } = await fixture();
    const view = renderObservedWorkspace({ ...ports,
      runProjectList: async () => ({ status: "success", httpStatus: 200, response: {
        schemaId: PROJECT_LIST_RESPONSE_SCHEMA_ID,
        projects: [{ projectRef: job.projectRef, description: "Only Project" }], nextCursor: null
      } }),
      runAnalysisKindList: async () => ({ status: "success", httpStatus: 200, response: {
        schemaId: ANALYSIS_KIND_LIST_RESPONSE_SCHEMA_ID, projectRef: job.projectRef,
        analysisKinds: [{ analysisKindRef: job.analysisKindRef, name: "Only Analysis" }], nextCursor: null
      } })
    });
    await importCredential(user);
    await user.click(screen.getByRole("button", { name: `Show projects for ${PRINCIPAL}` }));
    await waitFor(() => expect(view.current.snapshot.jobScoped.selectedJob).toMatchObject({
      observation: "current", snapshot: job, specification
    }));
    expect(view.current.snapshot.projectScope.selectedProjectRef).toBe(job.projectRef);
    expect(view.current.snapshot.projectScope.selectedAnalysisKindRef).toBe(job.analysisKindRef);
    expect(screen.getByRole("button", { name: "Select Project project:alpha" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "Select Only Analysis" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("keeps signing effects unavailable without a credential or HTTPS origin", async () => {
    const user = userEvent.setup();
    const base = testWorkspacePorts();
    const signSigningMaterial = vi.fn(base.signSigningMaterial);
    const runProjectList = vi.fn(base.runProjectList);
    const view = renderObservedWorkspace({ signSigningMaterial, runProjectList });
    act(() => view.current.commands.projectScope.refreshProjects());
    expect(runProjectList).not.toHaveBeenCalled();
    view.rerenderOrigin("http://api.example.test");
    await importCredential(user);
    act(() => view.current.commands.projectScope.refreshProjects());
    expect(view.current.snapshot.signingReadiness).toBe("https-required");
    expect(signSigningMaterial).not.toHaveBeenCalled();
    expect(runProjectList).not.toHaveBeenCalled();
  });

  it("aborts old scope discovery and rejects its late response after an origin change", async () => {
    const user = userEvent.setup();
    const gate = deferred<Awaited<ReturnType<WorkspacePorts["runProjectList"]>>>();
    let signal: AbortSignal | undefined;
    const runProjectList: WorkspacePorts["runProjectList"] = (request) => { signal = request.signal; return gate.promise; };
    const view = renderObservedWorkspace({ runProjectList });
    await importCredential(user);
    await user.click(screen.getByRole("button", { name: `Show projects for ${PRINCIPAL}` }));
    await waitFor(() => expect(signal).toBeDefined());
    view.rerenderOrigin("https://other.example.test");
    expect(signal?.aborted).toBe(true);
    const response = await testWorkspacePorts().runProjectList({} as never);
    await act(async () => gate.resolve(response));
    expect(view.current.snapshot.projectScope.selectedProjectRef).toBeNull();
    expect(screen.queryByRole("button", { name: "Select Project project:alpha" })).toBeNull();
  });

  it("admits a created Job only after its automatic authoritative read, superseding stale list work", async () => {
    const user = userEvent.setup();
    const { job, read, ports } = await fixture();
    const listGate = deferred<JobListResult>();
    const readGate = deferred<JobReadResult>();
    let listSignal: AbortSignal | undefined;
    const runJobCreate = vi.fn<WorkspacePorts["runJobCreate"]>(async (request) => {
      const body = parseJobCreateBody(request.signedRequest.body);
      return { status: "committed", httpStatus: 201, response: {
        schemaId: JOB_CREATE_RESPONSE_SCHEMA_ID, ...job, operationRef: body.operationRef,
        submitterRef: view.current.snapshot.identity.credential!.principalRef, replayed: false
      } };
    });
    const view = renderObservedWorkspace({ ...ports,
      runJobList: (request) => { listSignal = request.signal; return listGate.promise; },
      runJobRead: () => readGate.promise, runJobCreate });
    await importCredential(user);
    await prepareCreation(user);
    await user.click(screen.getByRole("button", { name: "Create job" }));
    await waitFor(() => expect(view.current.snapshot.jobCreate.workflow.tag).toBe("committed"));
    expect(view.current.snapshot.jobScoped.selectedJob).toBeUndefined();
    expect(listSignal?.aborted).toBe(false);
    const workflow = view.current.snapshot.jobCreate.workflow;
    if (workflow.tag !== "committed" || read.status !== "success") throw new Error("Expected creation receipt.");
    const receipt = workflow.response;
    await act(async () => readGate.resolve({ ...read, response: { ...read.response, job: {
      ...read.response.job, ...receipt, description: requireJobDescription("fixture", "Created fixture")
    } } }));
    await waitFor(() => expect(view.current.snapshot.jobScoped.selectedJob?.observation).toBe("current"));
    expect(view.current.snapshot.jobList.items.map((item) => item.jobRef)).toContain(job.jobRef);
    await act(async () => listGate.resolve(listed([])));
    await waitFor(() => expect(view.current.commands.resources.attempts.read().status).toBe("watching"));
    expect(view.current.snapshot.jobScoped.selectedJob?.snapshot.description).toBe("Created fixture");
    expect(view.current.snapshot.jobList.items.map((item) => item.jobRef)).toContain(job.jobRef);
  });

  it("uses one admitted Project and Analysis for listing and submission and blocks a full Project refresh", async () => {
    const user = userEvent.setup();
    const { ports } = await fixture();
    const base = testWorkspacePorts();
    const refresh = deferred<Awaited<ReturnType<WorkspacePorts["runProjectList"]>>>();
    const runProjectList = vi.fn(base.runProjectList).mockImplementationOnce(base.runProjectList).mockImplementation(() => refresh.promise);
    const runJobCreate = vi.fn<WorkspacePorts["runJobCreate"]>(async () => ({ status: "unconfirmed", cause: "network-error", message: "Fixture handoff." }));
    const view = renderObservedWorkspace({ ...ports, runProjectList, runJobCreate });
    await importCredential(user);
    await prepareCreation(user);
    expect(view.current.snapshot.projectScope.selectedAnalysisKindRef).toBe("nmr");
    await waitFor(() => expect(ports.runJobList).toHaveBeenCalled());
    expect(new URL(ports.runJobList.mock.calls[0]![0].signedRequest.url).searchParams.get("project_ref")).toBe("project:alpha");
    act(() => view.current.commands.projectScope.refreshProjects());
    await waitFor(() => expect(runProjectList).toHaveBeenCalledTimes(2));
    act(() => {
      const candidate = view.current.snapshot.jobCreate.workflow;
      if (candidate.tag === "editing") view.current.commands.jobCreate.submit(candidate);
    });
    expect(runJobCreate).not.toHaveBeenCalled();
    await act(async () => refresh.resolve(await base.runProjectList({} as never)));
    act(() => {
      const candidate = view.current.snapshot.jobCreate.workflow;
      if (candidate.tag !== "editing") throw new Error("Expected editable creation.");
      view.current.commands.jobCreate.submit(candidate);
    });
    await waitFor(() => expect(runJobCreate).toHaveBeenCalledOnce());
    const request = runJobCreate.mock.calls[0]![0];
    expect(parseJobCreateBody(request.signedRequest.body)).toMatchObject({ projectRef: "project:alpha", analysisKindRef: "nmr" });
  });

  it("derives from the selected Job into a visible draft and discards without changing its Analysis", async () => {
    const user = userEvent.setup();
    const { job, ports } = await fixture();
    const view = renderObservedWorkspace(ports);
    await importCredential(user);
    await selectProject(user);
    await waitFor(() => expect(view.current.snapshot.jobScoped.selectedJob?.snapshot.jobRef).toBe(job.jobRef));
    await waitFor(() => expect(view.current.snapshot.jobScoped.selectedJob?.specification).toBe(specification));
    await user.click(screen.getByRole("button", { name: "New from this" }));
    expect(screen.getByDisplayValue(specification)).toBeTruthy();
    expect(screen.getByDisplayValue(job.description)).toBeTruthy();
    expect(view.current.snapshot.projectScope.selectedAnalysisKindRef).toBe(job.analysisKindRef);
    act(() => {
      const draft = view.current.snapshot.jobCreate.workflow;
      if (draft.tag !== "editing") throw new Error("Expected derived draft.");
      view.current.commands.jobCreate.discardDraft(draft);
    });
    expect(view.current.snapshot.projectScope.selectedAnalysisKindRef).toBe(job.analysisKindRef);
    expect(view.current.snapshot.jobScoped.selectedJob?.snapshot.jobRef).toBe(job.jobRef);
  });

  it.each(["description", "cancellation", "state"] as const)("publishes an accepted %s change to both selected Job and directory", async (kind) => {
    const user = userEvent.setup();
    const { job, ports } = await fixture();
    const changed = { ...job, ...(kind === "description" ? { description: requireJobDescription("fixture", "Updated description") }
      : { state: kind === "cancellation" ? "cancelled" as const : "closed" as const }) };
    const view = renderObservedWorkspace({ ...ports,
      runJobDescriptionUpdate: async () => ({ status: "success", httpStatus: 200,
        response: { schemaId: JOB_DESCRIPTION_UPDATE_RESPONSE_SCHEMA_ID, job: changed } }),
      runJobCancellation: async () => ({ status: "committed", httpStatus: 200,
        response: { schemaId: JOB_CANCELLATION_RESPONSE_SCHEMA_ID, job: changed } }),
      runJobStateUpdate: async () => ({ status: "committed", httpStatus: 200,
        response: { schemaId: JOB_STATE_UPDATE_RESPONSE_SCHEMA_ID, job: changed } })
    });
    await importCredential(user);
    await selectProject(user);
    await waitFor(() => expect(view.current.snapshot.jobScoped.selectedJob?.observation).toBe("current"));
    act(() => {
      const { snapshot, commands } = view.current;
      const selected = snapshot.jobScoped.selectedJob!;
      if (kind === "description") {
        const update = snapshot.jobScoped.descriptionUpdate;
        if (update.status !== "idle") throw new Error("Expected idle description owner.");
        commands.selectedJob.saveDescription(selected, update, changed.description);
      } else if (kind === "state") commands.stateUpdate.update(selected);
      else {
        const target = snapshot.jobScoped.cancellation.target;
        if (target === undefined) throw new Error("Expected cancellation target.");
        commands.cancellation.begin(target);
      }
    });
    if (kind === "cancellation") act(() => view.current.commands.cancellation.confirm(view.current.snapshot.jobScoped.cancellation.state));
    await waitFor(() => expect(view.current.snapshot.jobScoped.selectedJob?.snapshot).toEqual(changed));
    expect(view.current.snapshot.jobList.items.find((item) => item.jobRef === job.jobRef)).toEqual(changed);
  });

  it.each(["attempts", "results"] as const)("retires old %s on Job selection and publishes only current output", async (resource) => {
    const user = userEvent.setup();
    const { job, read, ports } = await fixture();
    const next = { ...job, jobRef: requireJobRef("fixture", "job:next"), operationRef: requireOperationRef("fixture", "operation:next") };
    const oldGate = deferred<void>();
    const nextGate = deferred<void>();
    let oldSignal: AbortSignal | undefined;
    let nextSignal: AbortSignal | undefined;
    const attempt = { executionAttemptRef: executionAttemptRef(`execution_attempt:sha256:${"a".repeat(64)}`),
      providerRef: providerRef("provider:late"), state: "in_progress" as const, providerCondition: null,
      startedAt: "2026-08-01T10:00:00Z", updatedAt: "2026-08-01T10:00:00Z" };
    const resultSchemaId = "nmrpeak.structure_candidates.result.v1";
    if (!isResultSchemaId(resultSchemaId)) throw new Error("Invalid Result schema fixture.");
    const result = { analysisResultRef: analysisResultRef(`analysis_result:sha256:${"b".repeat(64)}`),
      executionAttemptRef: attempt.executionAttemptRef, providerRef: attempt.providerRef, resultSchemaId,
      resultFingerprint: job.requestFingerprint, resultByteLength: 42, createdAt: attempt.startedAt };
    const currentAttempt = { ...attempt, executionAttemptRef: executionAttemptRef(`execution_attempt:sha256:${"d".repeat(64)}`), providerRef: providerRef("provider:current") };
    const currentResult = { ...result, analysisResultRef: analysisResultRef(`analysis_result:sha256:${"c".repeat(64)}`),
      executionAttemptRef: currentAttempt.executionAttemptRef, providerRef: currentAttempt.providerRef };
    async function waitForResponse(ref: typeof job.jobRef, signal: AbortSignal) {
      if (ref === job.jobRef) { oldSignal = signal; await oldGate.promise; }
      else { nextSignal = signal; await nextGate.promise; }
    }
    const view = renderObservedWorkspace({ ...ports, runJobList: async () => listed([job, next]),
      runJobRead: async (request) => read.status !== "success" ? read : ({ ...read,
        response: { ...read.response, job: parseJobReadRequestUrl(request.signedRequest.url).jobRef === job.jobRef ? job : next } }),
      runJobExecutionAttemptList: async (request) => {
        const ref = parseJobExecutionAttemptListRequestUrl(request.signedRequest.url).jobRef;
        if (resource === "attempts") await waitForResponse(ref, request.signal);
        return { status: "success", httpStatus: 200, response: {
          attempts: resource !== "attempts" ? [] : [ref === job.jobRef ? attempt : currentAttempt], nextCursor: null } };
      },
      runJobAnalysisResultList: async (request) => {
        const ref = parseJobAnalysisResultListRequestUrl(request.signedRequest.url).jobRef;
        if (resource === "results") await waitForResponse(ref, request.signal);
        return { status: "success", httpStatus: 200, response: { schemaId: JOB_ANALYSIS_RESULT_LIST_RESPONSE_SCHEMA_ID,
          jobRef: ref, results: resource !== "results" ? [] : [ref === job.jobRef ? result : currentResult], nextCursor: null } };
      }
    });
    await importCredential(user);
    await selectProject(user);
    act(() => view.current.commands.jobList.select(job.jobRef));
    await waitFor(() => expect(oldSignal).toBeDefined());
    act(() => view.current.commands.jobList.select(next.jobRef));
    expect(oldSignal?.aborted).toBe(true);
    try {
      await waitFor(() => expect(nextSignal).toBeDefined());
    } finally {
      await act(async () => oldGate.resolve());
    }
    expect(screen.queryByText("provider:late")).toBeNull();
    expect(view.current.snapshot.jobScoped.selectedJob?.snapshot.jobRef).toBe(next.jobRef);
    const staleHref = buildResultViewerHref({ jobRef: job.jobRef, analysisResultRef: result.analysisResultRef,
      credentialRef: view.current.snapshot.identity.credential!.credentialId });
    expect(document.querySelector(`a[href="${staleHref}"]`)).toBeNull();
    await act(async () => nextGate.resolve());
    if (resource === "results") {
      const expected = buildResultViewerHref({ jobRef: next.jobRef, analysisResultRef: currentResult.analysisResultRef,
        credentialRef: view.current.snapshot.identity.credential!.credentialId });
      await waitFor(() => expect(document.querySelector(`a[href="${expected}"]`)).not.toBeNull());
    } else {
      await waitFor(() => {
        const state = view.current.snapshot.jobScoped.executionAttempts;
        expect(state.status !== "idle" && state.attempts).toEqual([currentAttempt]);
        expect(view.current.commands.resources.results.read().status).toBe("watching");
      });
    }
    expect(screen.queryByText("provider:late")).toBeNull();
  });

  it("retires pending Project-dependent reads on a real Project switch", async () => {
    const user = userEvent.setup();
    const { ports } = await fixture();
    const gate = deferred<JobListResult>();
    let oldSignal: AbortSignal | undefined;
    const view = renderObservedWorkspace({ ...ports, runJobList: (request) => {
      const project = new URL(request.signedRequest.url).searchParams.get("project_ref");
      if (project === "project:alpha") { oldSignal = request.signal; return gate.promise; }
      return Promise.resolve({ status: "success", httpStatus: 200, response: {
        schemaId: JOB_LIST_RESPONSE_SCHEMA_ID, projectRef: projectRef("project:next"), jobs: [], nextCursor: null } });
    } });
    await importCredential(user);
    await selectProject(user);
    await waitFor(() => expect(oldSignal).toBeDefined());
    await user.click(screen.getByRole("button", { name: "Select Project project:next" }));
    expect(oldSignal?.aborted).toBe(true);
    await act(async () => gate.resolve(listed()));
    expect(view.current.snapshot.projectScope.selectedProjectRef).toBe("project:next");
    expect(view.current.snapshot.jobScoped.selectedJob).toBeUndefined();
    expect(view.current.snapshot.jobList.items).toEqual([]);
  });

  it("clears an outgoing credential's editable Job draft before accepting another authority", async () => {
    const user = userEvent.setup();
    const { ports } = await fixture();
    const view = renderObservedWorkspace(ports);
    await importCredential(user);
    await prepareCreation(user);
    const before = view.current.snapshot.identity.contextKey;
    await user.click(screen.getByRole("button", { name: "Add credential" }));
    await importCredential(user);
    await waitFor(() => expect(view.current.snapshot.identity.contextKey).not.toBe(before));
    expect(view.current.snapshot.jobCreate.workflow).toMatchObject({ tag: "editing", draft: {
      description: "", specification: "", analysisKindSelection: { ref: null }
    } });
    expect(view.current.snapshot.jobScoped.selectedJob).toBeUndefined();
    expect(view.current.snapshot.projectScope.selectedProjectRef).toBeNull();
  });

  it("edits providers in the Job's Analysis and retains handed-off recovery under its original authority", async () => {
    const user = userEvent.setup();
    const { job, ports } = await fixture();
    const gate = deferred<Awaited<ReturnType<WorkspacePorts["runJobProviderSelectionUpdate"]>>>();
    let signal: AbortSignal | undefined;
    const runJobProviderSelectionUpdate = vi.fn<WorkspacePorts["runJobProviderSelectionUpdate"]>((request) => {
      signal = request.signal; return gate.promise;
    });
    const view = renderObservedWorkspace({ ...ports, runJobProviderSelectionUpdate,
      runJobProviderSelectionRead: async () => ({ status: "success", httpStatus: 200, response: { providerRefs: [providerRef("provider:one")] } }) });
    await importCredential(user);
    await selectProject(user);
    await waitFor(() => expect(view.current.snapshot.jobScoped.providerSelection.workflow.status).toBe("ready"));
    await user.click(await screen.findByRole("button", { name: "Select NMR short" }));
    act(() => {
      const candidate = view.current.snapshot.jobScoped.providerSelection.workflow;
      if (candidate.status !== "ready") throw new Error("Expected provider selection.");
      expect(view.current.commands.providerSelection.beginEditForJobAnalysis(candidate)).toBe(true);
    });
    expect(view.current.snapshot.projectScope.selectedAnalysisKindRef).toBe(job.analysisKindRef);
    act(() => {
      const draft = view.current.snapshot.jobScoped.providerSelection.workflow;
      if (draft.status !== "draft") throw new Error("Expected provider draft.");
      view.current.commands.providerSelection.clear(draft);
    });
    act(() => {
      const draft = view.current.snapshot.jobScoped.providerSelection.workflow;
      if (draft.status !== "draft") throw new Error("Expected cleared draft.");
      view.current.commands.providerSelection.preview(draft);
    });
    act(() => {
      const preview = view.current.snapshot.jobScoped.providerSelection.workflow;
      if (preview.status !== "preview-clear") throw new Error("Expected clear confirmation.");
      view.current.commands.providerSelection.confirm(preview);
    });
    await waitFor(() => expect(runJobProviderSelectionUpdate).toHaveBeenCalledOnce());
    view.rerenderOrigin("https://next.example.test");
    expect(signal?.aborted).toBe(true);
    const recovery = view.current.snapshot.jobScoped.providerSelection.recovery;
    expect(recovery).toMatchObject({ status: "unconfirmed", scope: { jobRef: job.jobRef, apiOrigin: "https://api.example.test" } });
    await act(async () => gate.resolve({ status: "unconfirmed", cause: "network-error", message: "Late provider settlement." }));
    expect(view.current.snapshot.jobScoped.providerSelection.recovery).toBe(recovery);
  });

  it("keeps a handed-off creation owned when only its view fails and retries presentation without resubmitting", async () => {
    const user = userEvent.setup();
    const { ports } = await fixture();
    const gate = deferred<Awaited<ReturnType<WorkspacePorts["runJobCreate"]>>>();
    let signal: AbortSignal | undefined;
    const runJobCreate = vi.fn<WorkspacePorts["runJobCreate"]>((request) => { signal = request.signal; return gate.promise; });
    const view = renderObservedWorkspace({ ...ports, runJobList: async () => listed([]), runJobCreate });
    await importCredential(user);
    await prepareCreation(user);
    await user.click(screen.getByRole("button", { name: "Create job" }));
    await waitFor(() => expect(runJobCreate).toHaveBeenCalledOnce());
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    act(() => view.failPresentation());
    await screen.findByText("Workspace view could not be displayed.");
    expect(signal?.aborted).toBe(false);
    await act(async () => gate.resolve({ status: "unconfirmed", cause: "network-error", message: "Fixture settlement." }));
    expect(view.current.snapshot.jobCreate.workflow.tag).toBe("unconfirmed");
    view.restorePresentation();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByRole("button", { name: "Select Job submission" });
    expect(runJobCreate).toHaveBeenCalledOnce();
    errors.mockRestore();
  });

  it("root unmount aborts handed-off creation and prevents follow-up reads", async () => {
    const user = userEvent.setup();
    const { ports } = await fixture();
    const gate = deferred<Awaited<ReturnType<WorkspacePorts["runJobCreate"]>>>();
    let signal: AbortSignal | undefined;
    const runJobCreate = vi.fn<WorkspacePorts["runJobCreate"]>((request) => { signal = request.signal; return gate.promise; });
    const view = renderObservedWorkspace({ ...ports, runJobList: async () => listed([]), runJobCreate });
    await importCredential(user);
    await prepareCreation(user);
    act(() => {
      const workflow = view.current.snapshot.jobCreate.workflow;
      if (workflow.tag !== "editing") throw new Error("Expected editable draft.");
      view.current.commands.jobCreate.submit(workflow);
    });
    await waitFor(() => expect(signal).toBeDefined());
    view.unmount();
    expect(signal?.aborted).toBe(true);
    await act(async () => gate.resolve({ status: "unconfirmed", cause: "network-error", message: "Late response." }));
    expect(ports.runJobRead).not.toHaveBeenCalled();
  });
});
