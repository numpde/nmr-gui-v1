import { jobSelectionTarget } from "../../../src/features/workspace/job-request-scope";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { createApiClient } from "../../../src/api/client";
import type { JobProviderSelectionReadResult } from "../../../src/api/job-provider-selection-read";
import type { JobProviderSelectionUpdateResult } from "../../../src/api/job-provider-selection-update";
import { requireJobRef } from "../../../src/api/job-ref";
import {
  importClientSigningJson,
  type ImportedSigningCredential
} from "../../../src/auth/client-signing-credential";
import { createJobProviderSelectionCoordinator } from "../../../src/features/workspace/coordinators/job-provider-selection-coordinator";
import {
  createJobProviderSelectionController,
  type JobProviderSelectionController
} from "../../../src/features/workspace/job-provider-selection-controller";
import type { JobProviderSelectionState } from "../../../src/features/workspace/job-provider-selection-workflow";
import type { JobRequestScope } from "../../../src/features/workspace/job-request-scope";
import {
  type SignedRequestPreparer
} from "../../../src/features/workspace/signed-request-preparation";
import { createSignedRequestRuntime } from "../../../src/features/workspace/signed-request-runtime";
import { CLIENT_SIGNING_JSON } from "../helpers/client-signing-credential";
import {
  principalRef,
  projectRef,
  providerRef
} from "../helpers/public-api-refs";

const API_CLIENT = createApiClient({ nmrApiOrigin: "https://api.example.test" });
const JOB_REF = requireJobRef("Test Job", "job:test");
const ACTOR_REF = principalRef("principal:owner");
const ALPHA = providerRef("provider:alpha");
const BETA = providerRef("provider:beta");
const SCOPE: JobRequestScope = Object.freeze({
  apiOrigin: API_CLIENT.origin,
  credentialRevision: 1,
  principalRef: ACTOR_REF,
  projectRef: projectRef("project:test"),
  jobRef: JOB_REF
});

let credential: ImportedSigningCredential & { principalRef: typeof ACTOR_REF };

beforeAll(async () => {
  credential = {
    ...await importClientSigningJson(CLIENT_SIGNING_JSON),
    principalRef: ACTOR_REF
  };
});

function signedPreparer() {
  return {
    get: vi.fn(async (input) => ({
      method: "GET",
      url: input.url,
      headers: { Signature: "[signed]", "Signature-Input": "[signed]" }
    })),
    json: vi.fn(async (input) => ({
      method: "PUT",
      url: input.url,
      headers: { Signature: "[signed]", "Signature-Input": "[signed]" },
      body: input.body
    }))
  } as unknown as SignedRequestPreparer;
}

function setup(initial: JobProviderSelectionState = {
  workflow: { status: "ready" as const, scope: SCOPE, currentProviderRefs: [ALPHA] },
  recovery: null
}) {
  const controller = createJobProviderSelectionController(initial);
  const runtime = createSignedRequestRuntime(() => "2026-08-03T00:00:00Z");
  let currentCredential: ImportedSigningCredential | null = credential;
  let currentScope: JobRequestScope | undefined = SCOPE;
  let importRunning = false;
  let usable = true;
  let selectionDisabledReason: string | undefined;
  let currentApiClient = API_CLIENT;
  const runRead = vi.fn(async (): Promise<JobProviderSelectionReadResult> => ({
    status: "success",
    httpStatus: 200,
    response: { providerRefs: [BETA, ALPHA] }
  }));
  const runUpdate = vi.fn(async (): Promise<JobProviderSelectionUpdateResult> => ({
    status: "committed",
    httpStatus: 200,
    response: { providerRefs: [BETA] }
  }));
  const arm = vi.fn();
  const onUpdateEvent = vi.fn();
  const selectedTarget = jobSelectionTarget(SCOPE, SCOPE.jobRef);
  let currentTarget = selectedTarget;
  const reportCommitted = vi.fn();
  const reportDefinitiveFailure = vi.fn();
  const preparer = signedPreparer();
  const signedRequests = {
    beginRead: vi.fn(() => runtime.begin("job-provider-selection-read")),
    executeRead: runtime.executeRead,
    beginUpdate: () => runtime.begin("job-provider-selection-update"),
    isCurrentUpdate: runtime.isCurrent,
    releaseUpdate: vi.fn(runtime.release),
    publishUpdateHandoff: vi.fn(runtime.publishHandoff),
    publishUpdateSettlement: vi.fn(runtime.publishSettlement)
  };
  const coordinator = createJobProviderSelectionCoordinator({
    controller,
    signedRequests,
    signedRequestPreparer: {
      signRead: preparer.get,
      signUpdate: (input) => preparer.json({
        method: "PUT",
        credential: input.credential,
        url: input.url,
        body: input.body,
        expectedApiOrigin: input.expectedApiOrigin
      })
    },
    runJobProviderSelectionRead: runRead,
    runJobProviderSelectionUpdate: runUpdate,
    armTabLocalRecovery: arm,
    onUpdateEvent,
    reportCommitted,
    reportDefinitiveFailure,
    readCredentialAuthority: () => ({
      credential: currentCredential,
      credentialRevision: currentScope?.credentialRevision ?? 1,
      credentialImportRunning: importRunning
    }),
    readApiClient: () => currentApiClient,
    readSelectionEditDisabledReason: () => selectionDisabledReason,
    readCurrentJobScope: () => currentScope,
    readSelectedJobTarget: () => currentTarget,
    credentialIsUsable: () => usable
  });
  return {
    controller,
    coordinator,
    selectedTarget,
    setTarget(next: typeof selectedTarget) { currentTarget = next; },
    blockSelection: (reason: string) => { selectionDisabledReason = reason; },
    runtime,
    signedRequests,
    preparer,
    runRead,
    runUpdate,
    arm,
    onUpdateEvent,
    reportCommitted,
    reportDefinitiveFailure,
    setCredential(next: ImportedSigningCredential | null) { currentCredential = next; },
    setScope(next: JobRequestScope | undefined) { currentScope = next; },
    setImportRunning(next: boolean) { importRunning = next; },
    setUsable(next: boolean) { usable = next; },
    setApiClient(next: typeof API_CLIENT) { currentApiClient = next; }
  };
}

function draft(controller: JobProviderSelectionController) {
  const ready = controller.read().workflow;
  if (ready.status !== "ready") throw new Error("Expected ready provider selection.");
  const draft = controller.beginEdit(ready);
  if (draft === undefined) throw new Error("Expected draft.");
  const replaced = controller.replaceDraft(draft, [BETA]);
  if (replaced === undefined) throw new Error("Expected replacement draft.");
  return replaced;
}

function preview(controller: JobProviderSelectionController) {
  const replaced = draft(controller);
  const candidate = controller.previewDraft(replaced);
  if (candidate === undefined) throw new Error("Expected preview.");
  return candidate;
}

describe("Job-provider-selection coordinator", () => {
  it("reports a committed provider change for the target captured before confirmation publication", async () => {
    const test = setup();
    const candidate = preview(test.controller);
    const replacement = jobSelectionTarget(SCOPE, SCOPE.jobRef);
    const unsubscribe = test.controller.subscribe(() => {
      if (test.controller.read().workflow.status === "preparing") test.setTarget(replacement);
    });
    expect(test.coordinator.confirm(candidate)).toBe(true);
    await vi.waitFor(() => expect(test.onUpdateEvent).toHaveBeenCalledExactlyOnceWith({ kind: "job-providers-changed", target: test.selectedTarget }));
    expect(test.onUpdateEvent.mock.calls[0]![0].target).not.toBe(replacement);
    unsubscribe();
  });

  it("does not report a provider change for unchanged accepted metadata or uncertainty", async () => {
    const unchanged = setup();
    unchanged.runUpdate.mockResolvedValue({ status: "committed", httpStatus: 200, response: { providerRefs: [ALPHA] } });
    unchanged.coordinator.confirm(preview(unchanged.controller));
    await vi.waitFor(() => expect(unchanged.reportCommitted).toHaveBeenCalledOnce());
    expect(unchanged.onUpdateEvent).not.toHaveBeenCalled();
    const uncertain = setup();
    uncertain.runUpdate.mockRejectedValue(new Error("lost response"));
    uncertain.coordinator.confirm(preview(uncertain.controller));
    await vi.waitFor(() => expect(uncertain.controller.read().workflow.status).toBe("unconfirmed"));
    expect(uncertain.onUpdateEvent).not.toHaveBeenCalled();
  });

  it("constructs without effects and makes missing authority a no-op", async () => {
    const test = setup();
    test.setCredential(null);
    await expect(test.coordinator.readCurrent()).resolves.toBeUndefined();
    expect(test.runRead).not.toHaveBeenCalled();
    expect(test.runtime.readHistory()).toEqual([]);
    expect(Object.isFrozen(test.coordinator)).toBe(true);
  });

  it("requires the exact current preview before starting an update", () => {
    const test = setup();
    const candidate = preview(test.controller);
    expect(test.coordinator.confirm({ ...candidate })).toBe(false);
    expect(test.runUpdate).not.toHaveBeenCalled();
    expect(test.runtime.readHistory()).toEqual([]);
  });

  it("settles an explicit read through the exact controller candidate", async () => {
    const test = setup({ workflow: { status: "idle" }, recovery: null });
    await test.coordinator.readCurrent();
    expect(test.runRead).toHaveBeenCalledOnce();
    expect(test.controller.read().workflow).toMatchObject({
      status: "ready"
    });
    expect(test.controller.read().workflow).toMatchObject({
      status: "ready",
      currentProviderRefs: [BETA, ALPHA]
    });
    expect(test.runtime.readHistory()).toHaveLength(1);
  });

  it("rejects read origin mismatch before semantic or request admission", () => {
    const test = setup({ workflow: { status: "idle" }, recovery: null });
    test.setApiClient(createApiClient({
      nmrApiOrigin: "https://other-api.example.test"
    }));

    test.coordinator.readCurrent();

    expect(test.controller.read().workflow).toEqual({ status: "idle" });
    expect(test.signedRequests.beginRead).not.toHaveBeenCalled();
    expect(test.preparer.get).not.toHaveBeenCalled();
    expect(test.runRead).not.toHaveBeenCalled();
    expect(test.runtime.readHistory()).toEqual([]);
  });

  it("orders semantic handoff, evidence, recovery arm, and runner entry", async () => {
    const test = setup();
    const candidate = preview(test.controller);
    const order: string[] = [];
    const originalPublishHandoff = test.runtime.publishHandoff;
    test.controller.subscribe(() => {
      if (test.controller.read().workflow.status === "running") {
        order.push("semantic handoff");
      }
    });
    const publish = test.signedRequests.publishUpdateHandoff.mockImplementation((snapshot, request) => {
      order.push("developer evidence");
      return originalPublishHandoff(snapshot, request);
    });
    test.arm.mockImplementation(() => order.push("recovery arm"));
    test.runUpdate.mockImplementation(async () => {
      order.push("runner");
      return { status: "committed", httpStatus: 200, response: { providerRefs: [BETA] } };
    });

    expect(test.coordinator.confirm(candidate)).toBe(true);
    await vi.waitFor(() => expect(test.runUpdate).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(order).toHaveLength(4));

    expect(order).toEqual(["semantic handoff", "developer evidence", "recovery arm", "runner"]);
    expect(publish).toHaveBeenCalledOnce();
  });

  it("keeps signing errors private and lets the user retry the unsent selection", async () => {
    const test = setup();
    vi.mocked(test.preparer.json).mockRejectedValueOnce(new Error("private signing detail"));
    test.coordinator.confirm(preview(test.controller));
    await vi.waitFor(() => expect(test.reportDefinitiveFailure).toHaveBeenCalledExactlyOnceWith(
      "Provider selection could not be prepared. No request was sent."
    ));
    expect(test.runUpdate).not.toHaveBeenCalled();
    expect(test.runtime.readHistory()).toEqual([]);
    const failed = test.controller.read().workflow;
    if (failed.status !== "preparation-failed") throw new Error("Expected preparation failure.");
    expect(test.coordinator.applyEdit(failed)).toBe(true);
    await vi.waitFor(() => expect(test.controller.read().workflow.status).toBe("committed"));
    expect(test.runUpdate).toHaveBeenCalledOnce();
  });

  it("preserves uncertainty and redacts a thrown update runner", async () => {
    const test = setup();
    const candidate = preview(test.controller);
    test.runUpdate.mockRejectedValue(new Error("private transport detail"));

    expect(test.coordinator.confirm(candidate)).toBe(true);
    await vi.waitFor(() => expect(test.controller.read().workflow).toMatchObject({
      status: "unconfirmed"
    }));

    expect(test.controller.read().workflow).toMatchObject({
      status: "unconfirmed",
      intendedProviderRefs: [BETA]
    });
    expect(test.runtime.readHistory()[0]?.snapshot.outcome).toMatchObject({
      kind: "client",
      cause: "port-failure"
    });
    expect(JSON.stringify(test.runtime.readHistory())).not.toContain(
      "private transport detail"
    );
    expect(test.signedRequests.releaseUpdate).toHaveBeenCalledOnce();
  });

  it("retains a safe reason for a rejected provider change", async () => {
    const test = setup();
    const candidate = preview(test.controller);
    test.runUpdate.mockResolvedValue({
      status: "rejected",
      httpStatus: 400,
      problemSource: "problem-json",
      problem: {
        type: "about:blank",
        title: `Provider selection is invalid for ${JOB_REF}`,
        status: 400,
        detail: `Rejected ${JOB_REF} for ${credential.credentialId}`
      }
    });

    expect(test.coordinator.confirm(candidate)).toBe(true);
    await vi.waitFor(() => expect(test.controller.read().workflow).toMatchObject({
      status: "rejected"
    }));

    const workflow = test.controller.read().workflow;
    if (workflow.status !== "rejected") {
      throw new Error("Expected rejected provider selection.");
    }
    expect(workflow.outcome.summary).toContain("Provider selection is invalid");
    expect(workflow.outcome.summary).not.toContain(JOB_REF);
    expect(workflow.outcome.summary).not.toContain(credential.credentialId);
    expect(test.reportDefinitiveFailure).toHaveBeenCalledOnce();
    expect(test.reportCommitted).not.toHaveBeenCalled();
  });

  it("owns exact draft editing, preview, and cancellation commands", () => {
    const test = setup();
    const ready = test.controller.read().workflow;
    if (ready.status !== "ready") throw new Error("Expected ready selection.");

    expect(test.coordinator.beginEdit({ ...ready })).toBe(false);
    expect(test.coordinator.beginEdit(ready)).toBe(true);
    const draft = test.controller.read().workflow;
    if (draft.status !== "draft") throw new Error("Expected draft selection.");

    expect(test.coordinator.replaceDraft({ ...draft }, [BETA])).toBe(false);
    expect(test.coordinator.replaceDraft(draft, [BETA])).toBe(true);
    const replaced = test.controller.read().workflow;
    if (replaced.status !== "draft") {
      throw new Error("Expected replacement draft.");
    }

    expect(test.coordinator.toggle(replaced, ALPHA, true)).toBe(true);
    const toggled = test.controller.read().workflow;
    if (toggled.status !== "draft") throw new Error("Expected toggled draft.");
    expect(toggled.draftProviderRefs).toEqual([ALPHA, BETA]);
    expect(test.coordinator.clear(toggled)).toBe(true);
    const cleared = test.controller.read().workflow;
    if (cleared.status !== "draft") throw new Error("Expected cleared draft.");
    expect(cleared.draftProviderRefs).toEqual([]);

    expect(test.coordinator.preview({ ...cleared })).toBe(false);
    expect(test.coordinator.preview(cleared)).toBe(true);
    const candidate = test.controller.read().workflow;
    if (
      candidate.status !== "preview-replace" &&
      candidate.status !== "preview-clear"
    ) throw new Error("Expected provider-selection preview.");

    expect(test.coordinator.cancel({ ...candidate })).toBe(false);
    expect(test.coordinator.cancel(candidate)).toBe(true);
    expect(test.controller.read().workflow.status).toBe("draft");
  });

  it("applies draft, preview, and preparation-failed edits directly", async () => {
    const draftTest = setup();
    const draftCandidate = draft(draftTest.controller);
    expect(draftTest.coordinator.applyEdit({ ...draftCandidate })).toBe(false);
    expect(draftTest.coordinator.applyEdit(draftCandidate)).toBe(true);

    const previewTest = setup();
    const previewCandidate = preview(previewTest.controller);
    expect(previewTest.coordinator.applyEdit(previewCandidate)).toBe(true);

    const failedTest = setup();
    const failedPreview = preview(failedTest.controller);
    failedTest.setImportRunning(true);
    expect(failedTest.coordinator.confirm(failedPreview)).toBe(true);
    const failedCandidate = failedTest.controller.read().workflow;
    if (failedCandidate.status !== "preparation-failed") {
      throw new Error("Expected preparation failure.");
    }
    failedTest.setImportRunning(false);
    expect(failedTest.coordinator.applyEdit(failedCandidate)).toBe(true);

    await vi.waitFor(() => expect(draftTest.runUpdate).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(previewTest.runUpdate).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(failedTest.runUpdate).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect([
      draftTest.controller.read().workflow.status,
      previewTest.controller.read().workflow.status,
      failedTest.controller.read().workflow.status
    ]).toEqual(["committed", "committed", "committed"]));
  });

  it("discards every edit depth back to the confirmed selection", () => {
    const draftTest = setup();
    const draftCandidate = draft(draftTest.controller);
    expect(draftTest.coordinator.discardEdit({ ...draftCandidate })).toBe(false);
    expect(draftTest.coordinator.discardEdit(draftCandidate)).toBe(true);
    expect(draftTest.controller.read().workflow.status).toBe("ready");

    const previewTest = setup();
    const previewCandidate = preview(previewTest.controller);
    expect(previewTest.coordinator.discardEdit(previewCandidate)).toBe(true);
    expect(previewTest.controller.read().workflow.status).toBe("ready");

    const failedTest = setup();
    const failedPreview = preview(failedTest.controller);
    failedTest.setImportRunning(true);
    expect(failedTest.coordinator.confirm(failedPreview)).toBe(true);
    const failedCandidate = failedTest.controller.read().workflow;
    if (failedCandidate.status !== "preparation-failed") {
      throw new Error("Expected preparation failure.");
    }
    expect(failedTest.coordinator.discardEdit(failedCandidate)).toBe(true);
    expect(failedTest.controller.read().workflow.status).toBe("ready");
  });
});


it("blocks selection changes while leaving reads and draft discard available", async () => {
  const test = setup();
  const ready = test.controller.read().workflow;
  if (ready.status !== "ready") throw new Error("Expected ready selection.");
  test.blockSelection("This Job is cancelled.");
  expect(test.coordinator.beginEdit(ready)).toBe(false);
  const candidate = draft(test.controller);
  expect(test.coordinator.toggle(candidate, ALPHA, true)).toBe(false);
  expect(test.coordinator.clear(candidate)).toBe(false);
  expect(test.coordinator.preview(candidate)).toBe(false);
  expect(test.coordinator.applyEdit(candidate)).toBe(false);
  expect(test.coordinator.discardEdit(candidate)).toBe(true);
  await test.coordinator.readCurrent();
  expect(test.runRead).toHaveBeenCalledOnce();
  expect(test.runUpdate).not.toHaveBeenCalled();
});

it("does not send a provider update if cancellation arrives during signing", async () => {
  const test = setup();
  const sign = test.preparer.json;
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  vi.mocked(test.preparer.json).mockImplementationOnce(async input => { await waiting; return sign(input); });
  expect(test.coordinator.confirm(preview(test.controller))).toBe(true);
  test.blockSelection("This Job is cancelled.");
  release();
  await vi.waitFor(() => expect(test.reportDefinitiveFailure).toHaveBeenCalledOnce());
  expect(test.reportDefinitiveFailure).toHaveBeenCalledWith(expect.stringContaining("No provider-selection update was sent"));
  expect(test.runUpdate).not.toHaveBeenCalled();
  expect(test.arm).not.toHaveBeenCalled();
  expect(test.controller.read().workflow.status).toBe("preparation-failed");
});

it("settles a dispatched provider update even when cancellation is observed", async () => {
  const test = setup();
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  test.runUpdate.mockImplementationOnce(async () => {
    await waiting;
    return { status: "committed", httpStatus: 200, response: { providerRefs: [BETA] } };
  });
  test.coordinator.confirm(preview(test.controller));
  await vi.waitFor(() => expect(test.runUpdate).toHaveBeenCalledOnce());
  test.blockSelection("This Job is cancelled.");
  release();
  await vi.waitFor(() => expect(test.reportCommitted).toHaveBeenCalledOnce());
  expect(test.controller.read().workflow.status).toBe("committed");
});
