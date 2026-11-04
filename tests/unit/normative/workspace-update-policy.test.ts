import { workspaceUpdatePorts } from "../helpers/workspace-update-ports";
import { jobSnapshot } from "../helpers/job-snapshot";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { applyWorkspaceUpdateEvent, WORKSPACE_UPDATE_RULES, type JobUpdateEvent, type WorkspaceUpdateEvent } from "../../../src/features/workspace/workspace-update-policy";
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
import { createJobUploadSetController } from "../../../src/features/workspace/job-upload-set-controller";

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

it("declares every cross-view mutation consequence in the shared executable policy", () => {
  for (const kind of ["job-created", "created-job-observed", "job-description-saved", "job-state-committed", "job-cancelled", "job-deleted", "upload-reserved", "upload-finalized", "upload-deleted"]) {
    expect(WORKSPACE_UPDATE_RULES).toHaveProperty(kind);
  }
});

it.each([false, true])("reconciles deleted Upload membership even when the directory consequence fails: %s", failDirectory => {
  const membership = createJobUploadSetController();
  const jobScope = { ...scope, jobRef: target.selection };
  membership.completeRead(membership.beginRead(jobScope)!, jobScope, [upload.uploadRef]);
  const directoryFailure = new Error("Directory refresh failed");
  const ports = workspaceUpdatePorts({ readProjectScope: () => scope,
    reconcileDeletedUploadMembership: deleted => membership.observeUploadDeletion(deleted.scope, deleted.uploadRef),
    refreshUploadsAfterDeletion: () => { if (failDirectory) throw directoryFailure; } });
  const apply = () => applyWorkspaceUpdateEvent({ kind: "upload-deleted", target: { scope, upload }, projectSelection: undefined }, ports);
  if (failDirectory) expect(apply).toThrow(directoryFailure); else apply();
  expect(membership.read().view).toMatchObject({ status: "ready", uploadRefs: [] });
  expect(ports.resources.attempts.startWatch).not.toHaveBeenCalled();
  expect(ports.resources.results.startWatch).not.toHaveBeenCalled();
});

it.each(["open", "closed"] as const)("reconciles confirmed %s state before deciding whether to watch", state => {
  const order: string[] = [];
  const snapshot = jobSnapshot({ jobRef: target.selection, projectRef: scope.projectRef, state });
  const merge = vi.fn(() => { order.push("merge"); });
  const watch = vi.fn(() => { order.push("watch"); });
  const ports = workspaceUpdatePorts({ readProjectScope: () => scope, readSelectedJobTarget: () => target,
    jobDirectory: { ...workspaceUpdatePorts().jobDirectory, applyVerifiedJobSnapshot: merge },
    resources: { attempts: { startWatch: watch }, results: { startWatch: vi.fn() } } });
  applyWorkspaceUpdateEvent({ kind: "job-state-committed", scope: { ...scope, jobRef: target.selection }, target, snapshot }, ports);
  expect(merge).toHaveBeenCalledExactlyOnceWith({ ...scope, jobRef: target.selection }, snapshot);
  expect(order).toEqual(state === "open" ? ["merge", "watch"] : ["merge"]);
  expect(ports.resources.results.startWatch).not.toHaveBeenCalled();
});

it("routes description, cancellation and deletion to their existing Job owners without reading or watching", () => {
  const snapshot = jobSnapshot({ jobRef: target.selection, projectRef: scope.projectRef });
  const ports = workspaceUpdatePorts({ readProjectScope: () => scope });
  const jobScope = { ...scope, jobRef: target.selection };
  applyWorkspaceUpdateEvent({ kind: "job-description-saved", scope: jobScope, snapshot }, ports);
  expect(ports.jobDirectory.applyVerifiedJobSnapshot).toHaveBeenCalledExactlyOnceWith(jobScope, snapshot);
  applyWorkspaceUpdateEvent({ kind: "job-cancelled", scope: jobScope, snapshot }, ports);
  expect(ports.jobDirectory.applyVerifiedJobSnapshot).toHaveBeenLastCalledWith(jobScope, snapshot);
  const committed = { status: "committed", actorRef: scope.principalRef, ...scope, jobRef: target.selection } as const;
  applyWorkspaceUpdateEvent({ kind: "job-deleted", committed }, ports);
  expect(ports.jobDirectory.applyCommittedDeletion).toHaveBeenCalledExactlyOnceWith(committed);
  expect(ports.resources.attempts.startWatch).not.toHaveBeenCalled();
  expect(ports.resources.results.startWatch).not.toHaveBeenCalled();
  expect(ports.refreshUploadsAfterMutation).not.toHaveBeenCalled();
});

it.each(["upload-reserved", "upload-finalized"] as const)("reads the Upload directory once for %s, without watching outputs", kind => {
  const ports = workspaceUpdatePorts({ readProjectScope: () => scope });
  applyWorkspaceUpdateEvent({ kind, scope }, ports);
  expect(ports.refreshUploadsAfterMutation).toHaveBeenCalledExactlyOnceWith(scope);
  expect(ports.resources.attempts.startWatch).not.toHaveBeenCalled();
  expect(ports.resources.results.startWatch).not.toHaveBeenCalled();
});

it("rejects old-Project action consequences without touching any current owner", () => {
  const ports = workspaceUpdatePorts({ readProjectScope: () => ({ ...scope, credentialRevision: 2 }) });
  const snapshot = jobSnapshot({ jobRef: target.selection, projectRef: scope.projectRef });
  const jobScope = { ...scope, jobRef: target.selection };
  applyWorkspaceUpdateEvent({ kind: "job-description-saved", scope: jobScope, snapshot }, ports);
  applyWorkspaceUpdateEvent({ kind: "job-state-committed", scope: jobScope, snapshot, target }, ports);
  applyWorkspaceUpdateEvent({ kind: "job-cancelled", scope: jobScope, snapshot }, ports);
  applyWorkspaceUpdateEvent({ kind: "upload-reserved", scope }, ports);
  applyWorkspaceUpdateEvent({ kind: "upload-finalized", scope }, ports);
  expect(ports.jobDirectory.applyVerifiedJobSnapshot).not.toHaveBeenCalled();
  expect(ports.refreshUploadsAfterMutation).not.toHaveBeenCalled();
  expect(ports.resources.attempts.startWatch).not.toHaveBeenCalled();
});

const uploadPorts = () => ({ ...workspaceUpdatePorts(), readProjectScope: () => scope, reconcileUploadDirectory: vi.fn(), acceptUploadMetadata: vi.fn() });

function harness() {
  let selected = target;
  const make = (watchCompletion: "change" | "deadline") => {
    const source = createPublishedStateController({ scope, observation: resourceRecords([{ id: "a", value: 1 }], x => x.id, true) });
    const refresh = vi.fn();
    return { source, refresh, resource: createRefreshableResource({ watchCompletion, ...source, refresh }) };
  };
  const attempts = make("deadline"); const results = make("change");
  return { attempts, results, select: (next: typeof target) => { selected = next; },
    dispatch: (next: WorkspaceUpdateEvent) => applyWorkspaceUpdateEvent(next, {
      ...uploadPorts(),
      readSelectedJobTarget: () => selected, resources: { attempts: attempts.resource, results: results.resource }
    }),
    dispose: () => { attempts.resource.dispose(); results.resource.dispose(); }
  };
}

it.each([["job-submitted", "attempts"], ["job-providers-changed", "attempts"], ["attempts-changed", "results"]] as const)("routes %s to %s exclusively", (kind, destination) => {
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
  for (const kind of ["job-submitted", "job-providers-changed", "attempts-changed"] as const) h.dispatch(event(kind));
  expect(h.attempts.refresh).not.toHaveBeenCalled();
  expect(h.results.refresh).not.toHaveBeenCalled();
  h.dispose();
});

it("has no feedback under generated Result publications and repeated events", () => {
  const h = harness();
  h.dispatch(event("job-submitted"));
  h.attempts.source.publish({ scope, observation: resourceRecords([{ id: "a", value: 2 }], x => x.id, true) });
  h.dispatch(event("attempts-changed"));
  const watching = h.attempts.resource.read();
  let elapsed = 0;
  let seed = 715;
  for (let step = 0; step < 256; step += 1) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    if (seed % 3 === 0) h.dispatch(event("attempts-changed"));
    else h.results.source.publish({ scope, observation: resourceRecords([{ id: "a", value: seed }], x => x.id, true) });
    if (seed % 5 === 0) h.dispatch(uploadEvent);
    elapsed += seed % 1000;
    vi.advanceTimersByTime(seed % 1000);
    expect(h.attempts.resource.read()).toEqual(elapsed < 60_000 ? watching : { status: "idle" });
    expect(h.attempts.refresh).toHaveBeenCalledTimes(1 + Math.floor(Math.min(elapsed, 59_999) / 10_000));
  }
  h.dispose();
  vi.advanceTimersByTime(120_000);
  expect(h.attempts.refresh).toHaveBeenCalledTimes(6);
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
  applyWorkspaceUpdateEvent(uploadEvent, { ...workspaceUpdatePorts(), readProjectScope: () => scope, readSelectedJobTarget: () => target,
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

it("starts a Result watch after accepted Attempt changes while an independent load is pending", async () => {
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  const resultRead = vi.fn(async () => undefined);
  const source = createPublishedStateController({ scope, observation: undefined });
  const results = createRefreshableResource({ watchCompletion: "change", ...source, refresh: resultRead });
  const attempts = { startWatch: vi.fn() };
  const settlement = startSelectedJobLoad({ state: { generation: 0 }, candidate: null,
    readCurrentJobScope: () => ({ ...scope, jobRef: target.selection }),
    readDetails: async () => {}, refreshProviderSelection: async () => {}, refreshUploadSelection: () => pending,
    refreshAttempts: async () => {
      await Promise.resolve();
      applyWorkspaceUpdateEvent(event("attempts-changed"), { ...uploadPorts(), readSelectedJobTarget: () => target, resources: { attempts, results } });
    },
    refreshResults: resultRead
  });
  try {
    await Promise.resolve();
    expect(results.read().status).toBe("watching");
    expect(resultRead).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(10_000);
    expect(resultRead).toHaveBeenCalledTimes(3);
    expect(attempts.startWatch).not.toHaveBeenCalled();
  } finally {
    release();
    await settlement;
    results.dispose();
  }
  expect(vi.getTimerCount()).toBe(0);
});
