// @vitest-environment jsdom
import { act, cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkspacePorts } from "../../../src/features/workspace/workspace-ports";
import { signRfc9421SigningMaterial } from "../../../src/auth/rfc9421-signing";
import { JOB_LIST_RESPONSE_SCHEMA_ID } from "../../../src/api/job-list";
import { requireOperationRef } from "../../../src/api/operation-ref";
import { requireJobRef } from "../../../src/api/job-ref";
import { jobSnapshot } from "../helpers/job-snapshot";
import { renderObservedWorkspace } from "../helpers/observed-workspace";
import { CLIENT_SIGNING_JSON, CLIENT_SIGNING_CREDENTIAL_ID } from "../helpers/client-signing-credential";

beforeEach(() => localStorage.setItem("nmr-gui:welcome-shown-at", String(Date.now())));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((complete) => { resolve = complete; });
  return { promise, resolve };
}
const job = jobSnapshot();
const other = jobSnapshot({ jobRef: requireJobRef("fixture", "job:other"), operationRef: requireOperationRef("fixture", "operation:other") });
const runJobList: WorkspacePorts["runJobList"] = async () => ({ status: "success", httpStatus: 200,
  response: { schemaId: JOB_LIST_RESPONSE_SCHEMA_ID, projectRef: job.projectRef, jobs: [job, other], nextCursor: null } });
type Observed = ReturnType<typeof renderObservedWorkspace>;
async function ready(ports: Partial<WorkspacePorts>) {
  const user = userEvent.setup();
  const view = renderObservedWorkspace({ runJobList, ...ports });
  await user.click(screen.getByLabelText("Use a credential"));
  await user.paste(CLIENT_SIGNING_JSON);
  await user.click(await screen.findByRole("button", { name: "Show projects for principal:user:test-user" }));
  await user.click(await screen.findByRole("button", { name: "Select Project project:alpha" }));
  await waitFor(() => expect(view.current.snapshot.jobList.items).toHaveLength(2));
  act(() => view.current.commands.jobList.select(job.jobRef));
  return view;
}
function beginDeletion(view: Observed) {
  act(() => view.current.commands.deletion.delete(view.current.snapshot.jobScoped.selectedJob!));
}
function deletionEvidence(view: Observed) {
  return view.current.snapshot.developerRequestHistory.find((entry) => entry.snapshot.owner === "job-deletion")?.snapshot;
}
function expectContextLocked(view: Observed) {
  expect(view.current.snapshot.identity.credentialChangeLocked).toBe(true);
  expect(view.current.snapshot.projectScope.projectSelectionLocked).toBe(true);
  expect(view.current.snapshot.jobList.selectionDisabled).toBe(true);
  const before = view.current.snapshot.jobScoped.selectedJob;
  act(() => view.current.commands.jobList.select(other.jobRef));
  expect(view.current.snapshot.jobScoped.selectedJob).toBe(before);
}
afterEach(() => { cleanup(); localStorage.clear(); vi.restoreAllMocks(); });

describe("Workspace deletion ownership", () => {
  it.each(["origin", "unmount"] as const)("never hands off deletion if %s changes during signing", async (boundary) => {
    const gate = deferred<void>();
    let completed = false;
    const signer = vi.fn(signRfc9421SigningMaterial);
    const runJobDeletion = vi.fn<WorkspacePorts["runJobDeletion"]>(async () => ({ status: "committed", httpStatus: 204 }));
    const view = await ready({ signSigningMaterial: signer, runJobDeletion });
    signer.mockImplementation(async (credential, material) => {
      if (material.method !== "DELETE") return signRfc9421SigningMaterial(credential, material);
      await gate.promise;
      const signed = await signRfc9421SigningMaterial(credential, material);
      completed = true;
      return signed;
    });
    beginDeletion(view);
    await waitFor(() => expect(view.current.snapshot.jobScoped.deletion.status).toBe("preparing"));
    if (boundary === "origin") view.rerenderOrigin("https://next.example.test");
    else view.unmount();
    await act(async () => gate.resolve());
    await waitFor(() => expect(completed).toBe(true));
    expect(runJobDeletion).not.toHaveBeenCalled();
    if (boundary === "origin") {
      expect(deletionEvidence(view)).toBeUndefined();
      expect(view.current.snapshot.jobScoped.deletion.status).toBe("idle");
    }
  });

  it("retains redacted handoff uncertainty across an origin change and ignores late success", async () => {
    const gate = deferred<Awaited<ReturnType<WorkspacePorts["runJobDeletion"]>>>();
    let signal: AbortSignal | undefined;
    const runJobDeletion = vi.fn<WorkspacePorts["runJobDeletion"]>((request) => { signal = request.signal; return gate.promise; });
    const view = await ready({ runJobDeletion });
    beginDeletion(view);
    await waitFor(() => expect(runJobDeletion).toHaveBeenCalledOnce());
    view.rerenderOrigin("https://next.example.test");
    expect(signal?.aborted).toBe(true);
    const recovery = view.current.snapshot.jobScoped.deletion;
    expect(recovery).toMatchObject({ status: "unconfirmed" });
    const evidence = deletionEvidence(view);
    expect(evidence?.outcome).toMatchObject({ cause: "stopped-waiting" });
    const serialized = JSON.stringify(evidence);
    expect(serialized).not.toContain(job.jobRef);
    expect(serialized).not.toContain(CLIENT_SIGNING_CREDENTIAL_ID);
    await act(async () => gate.resolve({ status: "committed", httpStatus: 204 }));
    expect(view.current.snapshot.jobScoped.deletion).toBe(recovery);
    expect(deletionEvidence(view)).toEqual(evidence);
  });

  it("locks authority and selection through signing, handoff and stopped-waiting uncertainty", async () => {
    const signing = deferred<void>();
    const response = deferred<Awaited<ReturnType<WorkspacePorts["runJobDeletion"]>>>();
    const signer = vi.fn(signRfc9421SigningMaterial);
    let signal: AbortSignal | undefined;
    const runJobDeletion = vi.fn<WorkspacePorts["runJobDeletion"]>((request) => { signal = request.signal; return response.promise; });
    const view = await ready({ signSigningMaterial: signer, runJobDeletion });
    signer.mockImplementation(async (credential, material) => {
      if (material.method !== "DELETE") return signRfc9421SigningMaterial(credential, material); await signing.promise; return signRfc9421SigningMaterial(credential, material); });
    beginDeletion(view);
    expectContextLocked(view);
    await act(async () => signing.resolve());
    await waitFor(() => expect(runJobDeletion).toHaveBeenCalledOnce());
    expectContextLocked(view);
    act(() => {
      const state = view.current.snapshot.jobScoped.deletion;
      if (state.status !== "running") throw new Error("Expected handed-off deletion.");
      view.current.commands.deletion.stopWaiting(state);
    });
    expect(signal?.aborted).toBe(true);
    expect(view.current.snapshot.jobScoped.deletion.status).toBe("unconfirmed");
    expectContextLocked(view);
    await act(async () => response.resolve({ status: "committed", httpStatus: 204 }));
    expect(view.current.snapshot.jobScoped.deletion.status).toBe("unconfirmed");
  });
});
