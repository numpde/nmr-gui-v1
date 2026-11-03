import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { applyWorkspaceUpdateEvent, type JobUpdateEvent, type WorkspaceUpdateEvent } from "../../../src/features/workspace/workspace-update-policy";
import { createRefreshableResource } from "../../../src/features/workspace/refreshable-resource";
import { createPublishedStateController } from "../../../src/ui/published-state-controller";
import { resourceRecords } from "../../../src/features/workspace/resource-observation";
import { jobSelectionTarget } from "../../../src/features/workspace/job-request-scope";
import { requireJobRef } from "../../../src/api/job-ref";
import { principalRef, projectRef } from "../helpers/public-api-refs";
import { startSelectedJobLoad } from "../../../src/features/workspace/coordinators/selected-job-load-coordinator";
import { parseUploadMetadata } from "../../../src/api/upload-metadata";
import { createUploadDirectoryController } from "../../../src/features/workspace/upload-directory-controller";
import { createSelectedUploadController } from "../../../src/features/workspace/selected-upload-controller";
import { refreshTarget } from "../../../src/features/workspace/page-target";

const scope = { apiOrigin: "https://api.example.test", credentialRevision: 1,
  principalRef: principalRef("principal:a"), projectRef: projectRef("project:a") };
const target = jobSelectionTarget(scope, requireJobRef("test", "job:a"));
const event = (kind: JobUpdateEvent["kind"]): JobUpdateEvent => ({ kind, target });
const upload = parseUploadMetadata({ upload_ref: `upload:sha256:${"a".repeat(64)}`, project_ref: scope.projectRef,
  creator_ref: scope.principalRef, description: "saved", byte_length: 3, created_at: "2026-09-09T00:00:00Z",
  content_hash: null, finalized_at: null })!;
const uploadTarget = { scope, uploadRef: upload.uploadRef };
const uploadEvent = { kind: "upload-description-saved", target: uploadTarget, upload } as const;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(0);
  vi.spyOn(performance, "now").mockImplementation(() => Date.now());
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

const uploadPorts = () => ({ readProjectScope: () => scope, reconcileUploadDirectory: vi.fn(), acceptUploadMetadata: vi.fn() });

function harness() {
  let selected = target;
  const make = () => {
    const source = createPublishedStateController({ scope, observation: resourceRecords([{ id: "a", value: 1 }], x => x.id, true) });
    const refresh = vi.fn();
    return { source, refresh, resource: createRefreshableResource({ ...source, refresh }) };
  };
  const attempts = make(); const results = make();
  return { attempts, results, select: (next: typeof target) => { selected = next; },
    dispatch: (next: WorkspaceUpdateEvent) => applyWorkspaceUpdateEvent(next, {
      ...uploadPorts(),
      readSelectedJobTarget: () => selected, resources: { attempts: attempts.resource, results: results.resource }
    }),
    dispose: () => { attempts.resource.dispose(); results.resource.dispose(); }
  };
}

it.each([["job-submitted", "attempts"], ["job-activated", "attempts"], ["job-providers-changed", "attempts"], ["attempts-changed", "results"]] as const)("routes %s to %s exclusively", (kind, destination) => {
  const h = harness();
  h.dispatch(event(kind));
  expect(h[destination].refresh).toHaveBeenCalledOnce();
  expect(h[destination === "attempts" ? "results" : "attempts"].refresh).not.toHaveBeenCalled();
  h.dispose();
  expect(vi.getTimerCount()).toBe(0);
});

it("rejects a stale event even after navigating back to the same Job", () => {
  const h = harness();
  h.select(jobSelectionTarget(scope, target.selection));
  for (const kind of ["job-submitted", "job-activated", "job-providers-changed", "attempts-changed"] as const) h.dispatch(event(kind));
  expect(h.attempts.refresh).not.toHaveBeenCalled();
  expect(h.results.refresh).not.toHaveBeenCalled();
  h.dispose();
});

it("has no feedback under generated Result publications and repeated events", () => {
  const h = harness();
  h.dispatch(event("job-activated"));
  h.attempts.source.publish({ scope, observation: resourceRecords([{ id: "a", value: 2 }], x => x.id, true) });
  h.dispatch(event("attempts-changed"));
  let seed = 715;
  for (let step = 0; step < 256; step += 1) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    if (seed % 3 === 0) h.dispatch(event("attempts-changed"));
    else h.results.source.publish({ scope, observation: resourceRecords([{ id: "a", value: seed }], x => x.id, true) });
    if (seed % 5 === 0) h.dispatch(uploadEvent);
    vi.advanceTimersByTime(seed % 1000);
    expect(h.attempts.refresh).toHaveBeenCalledOnce();
  }
  h.dispose();
  vi.advanceTimersByTime(120_000);
  expect(h.attempts.refresh).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

it("reconciles a confirmed Upload description after selection changes, without starting watches", () => {
  const directory = createUploadDirectoryController();
  directory.completeRead(directory.beginRead(scope, refreshTarget(scope))!, scope, {
    status: "success", response: { uploads: [{ ...upload, description: "old" }], nextCursor: null }
  });
  const selected = createSelectedUploadController();
  const other = { ...upload, uploadRef: parseUploadMetadata({ upload_ref: `upload:sha256:${"b".repeat(64)}`,
    project_ref: scope.projectRef, creator_ref: scope.principalRef, description: "other", byte_length: 3,
    created_at: upload.createdAt, content_hash: null, finalized_at: null })!.uploadRef };
  selected.complete(selected.begin({ scope, uploadRef: other.uploadRef })!, scope, { status: "success", response: other });
  const before = selected.read();
  const attempts = { startWatch: vi.fn() }; const results = { startWatch: vi.fn() };
  applyWorkspaceUpdateEvent(uploadEvent, { readProjectScope: () => scope, readSelectedJobTarget: () => target,
    resources: { attempts, results }, reconcileUploadDirectory: (target, metadata) => { directory.observeMetadata(target.scope, metadata); },
    acceptUploadMetadata: selected.acceptMetadata });
  expect(directory.read()).toMatchObject({ page: { uploads: [upload] } });
  expect(selected.read()).toBe(before);
  expect(attempts.startWatch).not.toHaveBeenCalled();
  expect(results.startWatch).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});

it.each(["Project", "API", "account", "credential revision"])("ignores Upload metadata after changing %s", changed => {
  const current = changed === "Project" ? { ...scope, projectRef: projectRef("project:other") }
    : changed === "API" ? { ...scope, apiOrigin: "https://other.example.test" }
    : changed === "account" ? { ...scope, principalRef: principalRef("principal:other") }
    : { ...scope, credentialRevision: 2 };
  const ports = { ...uploadPorts(), readProjectScope: () => current,
    readSelectedJobTarget: () => target, resources: { attempts: { startWatch: vi.fn() }, results: { startWatch: vi.fn() } } };
  applyWorkspaceUpdateEvent(uploadEvent, ports);
  expect(ports.reconcileUploadDirectory).not.toHaveBeenCalled();
  expect(ports.acceptUploadMetadata).not.toHaveBeenCalled();
});

it("rechecks scope after directory publication before touching selected metadata", () => {
  let current = scope;
  const ports = { ...uploadPorts(), readProjectScope: () => current,
    readSelectedJobTarget: () => target, resources: { attempts: { startWatch: vi.fn() }, results: { startWatch: vi.fn() } } };
  ports.reconcileUploadDirectory.mockImplementation(() => { current = { ...scope, credentialRevision: 2 }; });
  applyWorkspaceUpdateEvent(uploadEvent, ports);
  expect(ports.reconcileUploadDirectory).toHaveBeenCalledOnce();
  expect(ports.acceptUploadMetadata).not.toHaveBeenCalled();
});

it.each([false, true])("still accepts selected metadata when directory reconciliation throws; both fail: %s", bothFail => {
  const directoryFailure = new Error("Directory publication failed");
  const selectedFailure = new Error("Selected publication failed");
  const ports = { ...uploadPorts(), readSelectedJobTarget: () => target,
    resources: { attempts: { startWatch: vi.fn() }, results: { startWatch: vi.fn() } } };
  ports.reconcileUploadDirectory.mockImplementation(() => { throw directoryFailure; });
  if (bothFail) ports.acceptUploadMetadata.mockImplementation(() => { throw selectedFailure; });
  let caught: unknown;
  try { applyWorkspaceUpdateEvent(uploadEvent, ports); } catch (cause) { caught = cause; }
  expect(ports.acceptUploadMetadata).toHaveBeenCalledExactlyOnceWith(uploadTarget, upload);
  if (bothFail) expect((caught as AggregateError).errors).toEqual([directoryFailure, selectedFailure]);
  else expect(caught).toBe(directoryFailure);
});

it("uses the initial sequential Result read while manual refresh admission is blocked", async () => {
  let pending = false;
  let attemptRunning = false;
  const resultRead = vi.fn(async () => {
    expect(attemptRunning).toBe(false);
  });
  const source = createPublishedStateController({ scope, observation: undefined });
  const results = createRefreshableResource({ ...source, refresh: () => {
    if (!pending) void resultRead();
  } });
  const attempts = { startWatch: vi.fn() };
  const state = { generation: 0, settlement: Promise.resolve() };
  startSelectedJobLoad({ state, candidate: null,
    readCurrentJobScope: () => ({ ...scope, jobRef: target.selection }),
    publishPendingScope: next => { pending = next !== undefined; },
    readDetails: async () => {}, refreshProviderSelection: async () => {}, refreshUploadSelection: async () => {},
    refreshAttempts: async () => {
      attemptRunning = true;
      await Promise.resolve();
      attemptRunning = false;
      applyWorkspaceUpdateEvent(event("attempts-changed"), { ...uploadPorts(), readSelectedJobTarget: () => target, resources: { attempts, results } });
      expect(resultRead).not.toHaveBeenCalled();
    },
    refreshResults: resultRead
  });
  await state.settlement;
  expect(resultRead).toHaveBeenCalledOnce();
  expect(results.read().status).toBe("watching");
  vi.advanceTimersByTime(10_000);
  expect(resultRead).toHaveBeenCalledTimes(2);
  expect(attempts.startWatch).not.toHaveBeenCalled();
  results.dispose();
  expect(vi.getTimerCount()).toBe(0);
});
