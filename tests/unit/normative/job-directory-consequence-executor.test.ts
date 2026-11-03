import { describe, expect, it, vi } from "vitest";

import {
  JOB_LIST_RESPONSE_SCHEMA_ID
} from "../../../src/api/job-list";
import {
  JOB_READ_RESPONSE_SCHEMA_ID
} from "../../../src/api/job-read";
import { requireJobRef } from "../../../src/api/job-ref";
import type { JobListItem } from "../../../src/api/job-list";
import type { JobCreateWorkflow } from "../../../src/features/workspace/job-create-workflow";
import { createJobDirectoryController, jobDirectoryItemsForScope } from "../../../src/features/workspace/job-directory-controller";
import { refreshTarget } from "../../../src/features/workspace/page-target";
import { jobListReadAdmission } from "../../../src/features/workspace/job-list-read-admission";
import type { JobDirectorySelectionChange } from "../../../src/features/workspace/job-directory-controller";
import { jobSelectionTarget } from "../../../src/features/workspace/job-request-scope";
import {
  createJobDirectoryConsequenceExecutor,
  type JobDirectoryConsequenceExecutorPorts
} from "../../../src/features/workspace/job-directory-consequence-executor";
import { jobSnapshot } from "../helpers/job-snapshot";
import { testJobSpecification } from "../helpers/job-specification";
import { principalRef, projectRef } from "../helpers/public-api-refs";
import { createAutomaticEffectChain } from "../../../src/features/workspace/automatic-effect-chain";
import { selectedJobLoadEffect, startSelectedJobLoad } from "../../../src/features/workspace/coordinators/selected-job-load-coordinator";
import { createSignedRequestRuntime } from "../../../src/features/workspace/signed-request-runtime";
import { requireJobDescription } from "../../../src/api/job-description";
import { applyWorkspaceUpdateEvent } from "../../../src/features/workspace/workspace-update-policy";
import { workspaceUpdatePorts } from "../helpers/workspace-update-ports";
import { selectJobSnapshot } from "../../../src/features/workspace/selected-job-state";

const CHANGE = Object.freeze({
  previous: undefined,
  current: undefined,
  changed: false,
  targetChanged: false,
  enteredConflict: false,
  detailReadInvalidated: false,
  detailCandidate: null
}) satisfies JobDirectorySelectionChange;
const SCOPE = Object.freeze({
  apiOrigin: "https://api.example.test",
  credentialRevision: 1,
  principalRef: principalRef("principal:user:owner"),
  projectRef: projectRef("project:one")
});
const SNAPSHOT = jobSnapshot({
  jobRef: requireJobRef("created Job", "job:created"),
  projectRef: SCOPE.projectRef
});
const RESPONSE = Object.freeze({
  schemaId: JOB_READ_RESPONSE_SCHEMA_ID,
  job: SNAPSHOT,
  specification: testJobSpecification("created Job")
});
const COMMITTED = Object.freeze({ tag: "committed" }) as Extract<
  JobCreateWorkflow,
  { tag: "committed" }
>;

function ports(
  overrides: Omit<Partial<JobDirectoryConsequenceExecutorPorts>, "controller"> &
    Readonly<{
      controller?: Partial<JobDirectoryConsequenceExecutorPorts["controller"]>;
    }> = {}
): JobDirectoryConsequenceExecutorPorts {
  const unused = () => {
    throw new Error("This authority is not used by the command under test.");
  };
  const { controller: controllerOverrides, ...portOverrides } = overrides;
  const controller = {
    mergeJobSnapshot: vi.fn(() => CHANGE),
    removeJob: vi.fn(() => CHANGE),
    recordCreatedJob: vi.fn(() => CHANGE),
    selectCandidate: vi.fn(() => CHANGE),
    selectSoleCompleteJob: vi.fn(() => undefined),
    ...controllerOverrides
  };
  return {
    descriptionUpdateController: { reconcileObservation: vi.fn() },
    cancellationController: { reconcileListObservation: vi.fn() },
    stateUpdateController: { observe: vi.fn() },
    readCurrentProjectScope: unused,
    readSelectedJobState: () => undefined,
    readSelectedJobTarget: () => undefined,
    jobSelectionChangeAllowed: () => true,
    readJobCreate: unused,
    readJobList: () => ({ status: "idle" }),
    readJobDescriptionUpdate: unused,
    cancelJobList: vi.fn(),
    captureJobListCancellation: () => vi.fn(),
    retainCreatedJobs: true,
    executeContextTransition: vi.fn(),
    ...portOverrides,
    controller
  };
}

it.each(["ordinary", "newer", "newer-and-throw"])("retires only the Job list superseded by a confirmed snapshot: %s", mode => {
  const controller = createJobDirectoryController();
  controller.completeListRead(controller.beginListRead(SCOPE, refreshTarget(SCOPE))!,
    { status: "success", httpStatus: 200, response: { schemaId: JOB_LIST_RESPONSE_SCHEMA_ID, projectRef: SCOPE.projectRef, jobs: [SNAPSHOT], nextCursor: null } });
  const old = controller.beginListRead(SCOPE, refreshTarget(SCOPE))!;
  const requests = createSignedRequestRuntime();
  const oldRequest = requests.begin("job-list");
  let newer: typeof oldRequest | undefined;
  let replaced = false;
  const unsubscribe = controller.subscribe(() => {
    if (replaced || controller.read().list.status !== "invalid") return;
    replaced = true;
    if (mode !== "ordinary") {
      newer = requests.begin("job-list");
      controller.beginListRead(SCOPE, refreshTarget(SCOPE));
    }
    if (mode === "newer-and-throw") throw new Error("Publication failed");
  });
  const executor = createJobDirectoryConsequenceExecutor(ports({ controller, readJobList: () => controller.read().list,
    captureJobListCancellation: () => requests.captureCancellation("job-list") }));
  const update = { ...SNAPSHOT, description: requireJobDescription("updated", "Saved") };
  try {
    const apply = () => executor.applyVerifiedJobSnapshot({ ...SCOPE, jobRef: SNAPSHOT.jobRef }, update);
    if (mode === "newer-and-throw") expect(apply).toThrow("Publication failed"); else apply();
    expect(oldRequest.lease.signal.aborted).toBe(true);
    if (newer !== undefined) expect(newer.lease.signal.aborted).toBe(false);
    expect(controller.ownsListRead(old)).toBe(false);
    expect(controller.read().list).toMatchObject({ response: { jobs: [update] } });
  } finally { unsubscribe(); requests.cancelAll(); }
});

it("reconciles cancellation through the generic snapshot owner and preserves terminal state", () => {
  const controller = createJobDirectoryController();
  const response = { schemaId: JOB_LIST_RESPONSE_SCHEMA_ID, projectRef: SCOPE.projectRef, jobs: [SNAPSHOT], nextCursor: null } as const;
  controller.completeListRead(controller.beginListRead(SCOPE, refreshTarget(SCOPE))!, { status: "success", httpStatus: 200, response });
  const old = controller.beginListRead(SCOPE, refreshTarget(SCOPE))!;
  const requests = createSignedRequestRuntime();
  const oldRequest = requests.begin("job-list");
  const executor = createJobDirectoryConsequenceExecutor(ports({ controller, readJobList: () => controller.read().list,
    captureJobListCancellation: () => requests.captureCancellation("job-list") }));
  const cancelled = { ...SNAPSHOT, state: "cancelled" as const };
  try {
    applyWorkspaceUpdateEvent({ kind: "job-cancelled", scope: { ...SCOPE, jobRef: SNAPSHOT.jobRef }, snapshot: cancelled },
      workspaceUpdatePorts({ readProjectScope: () => SCOPE, jobDirectory: executor }));
    expect(oldRequest.lease.signal.aborted).toBe(true);
    controller.completeListRead(old, { status: "success", httpStatus: 200, response });
    expect(controller.read().list).toMatchObject({ status: "invalid", response: { jobs: [cancelled] } });
    const fresh = controller.beginListRead(SCOPE, refreshTarget(SCOPE))!;
    controller.completeListRead(fresh, { status: "success", httpStatus: 200, response });
    expect(controller.read().list).toMatchObject({ status: "success", response: { jobs: [{ state: "cancelled" }] } });
  } finally { requests.cancelAll(); }
});

it("does not retire another Project's pending list when a current-Project cancellation arrives", () => {
  const foreign = { ...SCOPE, projectRef: projectRef("project:other") };
  const controller = createJobDirectoryController();
  const pending = controller.beginListRead(foreign, refreshTarget(foreign))!;
  const requests = createSignedRequestRuntime();
  const lease = requests.begin("job-list");
  const capture = vi.fn(() => requests.captureCancellation("job-list"));
  const executor = createJobDirectoryConsequenceExecutor(ports({ controller, readJobList: () => controller.read().list,
    captureJobListCancellation: capture }));
  try {
    applyWorkspaceUpdateEvent({ kind: "job-cancelled", scope: { ...SCOPE, jobRef: SNAPSHOT.jobRef }, snapshot: { ...SNAPSHOT, state: "cancelled" } },
      workspaceUpdatePorts({ readProjectScope: () => SCOPE, jobDirectory: executor }));
    expect(capture).not.toHaveBeenCalled();
    expect(lease.lease.signal.aborted).toBe(false);
    expect(controller.ownsListRead(pending)).toBe(true);
  } finally { requests.cancelAll(); }
});

it.each(["throw", "newer", "newer-and-throw"])("retires only the list superseded by confirmed deletion despite %s", mode => {
  const controller = createJobDirectoryController();
  const old = controller.beginListRead(SCOPE, refreshTarget(SCOPE))!;
  const requests = createSignedRequestRuntime();
  const previous = requests.begin("job-list");
  let newer: typeof previous | undefined;
  let published = false;
  const unsubscribe = controller.subscribe(() => {
    if (published || controller.read().list.status !== "invalid") return;
    published = true;
    if (mode !== "throw") {
      newer = requests.begin("job-list");
      controller.beginListRead(SCOPE, refreshTarget(SCOPE));
    }
    if (mode !== "newer") throw new Error("Deletion publication failed");
  });
  const executor = createJobDirectoryConsequenceExecutor(ports({ controller, readJobList: () => controller.read().list,
    captureJobListCancellation: () => requests.captureCancellation("job-list") }));
  try {
    const apply = () => executor.applyCommittedDeletion({ status: "committed", actorRef: SCOPE.principalRef,
      ...SCOPE, jobRef: SNAPSHOT.jobRef });
    if (mode === "newer") apply(); else expect(apply).toThrow("Deletion publication failed");
    expect(previous.lease.signal.aborted).toBe(true);
    if (newer !== undefined) expect(newer.lease.signal.aborted).toBe(false);
    expect(controller.ownsListRead(old)).toBe(false);
  } finally { unsubscribe(); requests.cancelAll(); }
});

describe("Job-directory consequence executor", () => {
  it("does not apply an old transition after leaving and returning to the same Job", () => {
    const selected = { target: jobSelectionTarget(SCOPE, SNAPSHOT.jobRef), snapshot: SNAPSHOT, observation: "current" as const };
    const reselected = jobSelectionTarget(SCOPE, SNAPSHOT.jobRef);
    const chain = createAutomaticEffectChain({ scope: SCOPE, readScope: () => SCOPE, now: () => 0, reportBlocked: vi.fn() });
    const executeContextTransition = vi.fn();
    const executor = createJobDirectoryConsequenceExecutor(ports({
      readSelectedJobTarget: () => reselected, executeContextTransition
    }));

    executor.applySelectionChange({ ...CHANGE, current: selected, targetChanged: true }, chain);

    expect(executeContextTransition).not.toHaveBeenCalled();
  });

  it("does not select a Job in a new Project after an observation changes scope", () => {
    let currentScope = SCOPE;
    const chain = createAutomaticEffectChain({ scope: SCOPE, readScope: () => currentScope, now: () => 0, reportBlocked: vi.fn() });
    const selectSoleCompleteJob = vi.fn();
    const executor = createJobDirectoryConsequenceExecutor(ports({
      controller: { selectSoleCompleteJob },
      readJobList: () => ({ status: "success", ...SCOPE, httpStatus: 200,
        response: { schemaId: JOB_LIST_RESPONSE_SCHEMA_ID, projectRef: SCOPE.projectRef, jobs: [SNAPSHOT], nextCursor: null }, cursorHistory: [] }),
      readJobDescriptionUpdate: () => ({ status: "idle" }),
      stateUpdateController: { observe: () => { currentScope = { ...SCOPE, projectRef: projectRef("project:other") }; } }
    }));
    executor.applyJobListSettlement({ scope: SCOPE, settlement: {
      rejection: null, observedJobs: [SNAPSHOT], fullRefreshComplete: true, selection: CHANGE
    } }, chain);
    expect(selectSoleCompleteJob).not.toHaveBeenCalled();
  });

  it("does not apply a stale conflict after another Job is selected", () => {
    const selected = { target: jobSelectionTarget(SCOPE, SNAPSHOT.jobRef), snapshot: SNAPSHOT, observation: "conflicted" as const };
    const other = jobSelectionTarget(SCOPE, requireJobRef("new Job", "job:other"));
    const chain = createAutomaticEffectChain({ scope: SCOPE, readScope: () => SCOPE, now: () => 0, reportBlocked: vi.fn() });
    const executeContextTransition = vi.fn();
    const executor = createJobDirectoryConsequenceExecutor(ports({ readSelectedJobTarget: () => other, executeContextTransition }));
    executor.applySelectionChange({ ...CHANGE, current: selected, enteredConflict: true }, chain);
    expect(executeContextTransition).not.toHaveBeenCalled();
  });

  it("does not apply a stale conflict after the same Job has recovered", () => {
    const selected = { target: jobSelectionTarget(SCOPE, SNAPSHOT.jobRef), snapshot: SNAPSHOT, observation: "conflicted" as const };
    const recovered = { ...selected, observation: "current" as const };
    const chain = createAutomaticEffectChain({ scope: SCOPE, readScope: () => SCOPE, now: () => 0, reportBlocked: vi.fn() });
    const executeContextTransition = vi.fn();
    const executor = createJobDirectoryConsequenceExecutor(ports({ readSelectedJobState: () => recovered, readSelectedJobTarget: () => recovered.target, executeContextTransition }));
    executor.applySelectionChange({ ...CHANGE, current: selected, enteredConflict: true }, chain);
    expect(executeContextTransition).not.toHaveBeenCalled();
  });

  it("does not reset the new Project if reporting a blocked reload changes scope", () => {
    let currentScope = SCOPE;
    const selected = { target: jobSelectionTarget(SCOPE, SNAPSHOT.jobRef), snapshot: SNAPSHOT, observation: "current" as const };
    const chain = createAutomaticEffectChain({ scope: SCOPE, readScope: () => currentScope, now: () => 0,
      reportBlocked: () => { currentScope = { ...SCOPE, projectRef: projectRef("project:other") }; } });
    const executeContextTransition = vi.fn();
    const executor = createJobDirectoryConsequenceExecutor(ports({ readSelectedJobTarget: () => selected.target, executeContextTransition }));
    chain.dispatch(selectedJobLoadEffect({ ...SCOPE, jobRef: SNAPSHOT.jobRef }, selected), child =>
      executor.applySelectionChange({ ...CHANGE, current: selected, targetChanged: true, detailCandidate: selected }, child));
    expect(executeContextTransition).not.toHaveBeenCalled();
  });

  it("does not apply an old Project transition after the Project changes", () => {
    const other = { ...SCOPE, projectRef: projectRef("project:other") };
    const chain = createAutomaticEffectChain({ scope: SCOPE, readScope: () => other, now: () => 0, reportBlocked: vi.fn() });
    const selected = { target: jobSelectionTarget(SCOPE, SNAPSHOT.jobRef), snapshot: SNAPSHOT, observation: "current" as const };
    const executeContextTransition = vi.fn();
    const executor = createJobDirectoryConsequenceExecutor(ports({ readSelectedJobTarget: () => selected.target, executeContextTransition }));
    executor.applySelectionChange({ ...CHANGE, current: selected, targetChanged: true, detailCandidate: selected }, chain);
    expect(executeContextTransition).not.toHaveBeenCalled();
  });

  it("does not apply a stale Job transition after another Job is selected", () => {
    const selected = { target: jobSelectionTarget(SCOPE, SNAPSHOT.jobRef), snapshot: SNAPSHOT, observation: "current" as const };
    const other = jobSelectionTarget(SCOPE, requireJobRef("new Job", "job:other"));
    const chain = createAutomaticEffectChain({ scope: SCOPE, readScope: () => SCOPE, now: () => 0, reportBlocked: vi.fn() });
    const executeContextTransition = vi.fn();
    const executor = createJobDirectoryConsequenceExecutor(ports({ readSelectedJobTarget: () => other, executeContextTransition }));
    executor.applySelectionChange({ ...CHANGE, current: selected, targetChanged: true, detailCandidate: selected }, chain);
    expect(executeContextTransition).not.toHaveBeenCalled();
  });

  it("allows the first load for a newly selected Job after a slow list read", () => {
    let now = 0;
    const selected = { target: jobSelectionTarget(SCOPE, SNAPSHOT.jobRef), snapshot: SNAPSHOT, observation: "current" as const };
    const chain = createAutomaticEffectChain({ scope: SCOPE, readScope: () => SCOPE, now: () => now, reportBlocked: vi.fn() });
    const executeContextTransition = vi.fn();
    const executor = createJobDirectoryConsequenceExecutor(ports({ readSelectedJobTarget: () => selected.target, executeContextTransition }));
    chain.dispatch(["job-list", SCOPE.projectRef], child => {
      now = 60_000;
      executor.applySelectionChange({ ...CHANGE, current: selected, targetChanged: true, detailCandidate: selected }, child);
    });
    expect(executeContextTransition).toHaveBeenCalledOnce();
    expect(executeContextTransition.mock.calls[0]?.[0].followUps).toEqual([{ kind: "load-selected-job", candidate: selected }]);
  });

  it("admits a different Job selected within the same Project chain", () => {
    const firstScope = { ...SCOPE, jobRef: SNAPSHOT.jobRef };
    const nextSnapshot = { ...SNAPSHOT, jobRef: requireJobRef("next Job", "job:next") };
    const next = { target: jobSelectionTarget(SCOPE, nextSnapshot.jobRef), snapshot: nextSnapshot, observation: "current" as const };
    const blocked = vi.fn();
    const chain = createAutomaticEffectChain({ scope: SCOPE, readScope: () => SCOPE, now: () => 0, reportBlocked: blocked });
    const executeContextTransition = vi.fn();
    const executor = createJobDirectoryConsequenceExecutor(ports({ readSelectedJobTarget: () => next.target, executeContextTransition }));
    chain.dispatch(selectedJobLoadEffect(firstScope, null), child =>
      executor.applySelectionChange({ ...CHANGE, current: next, targetChanged: true, detailCandidate: next }, child));
    expect(executeContextTransition).toHaveBeenCalledOnce();
    expect(blocked).not.toHaveBeenCalled();
  });

  it("admits a current detail candidate after the same retained snapshot", () => {
    const jobScope = { ...SCOPE, jobRef: SNAPSHOT.jobRef };
    const retained = { target: jobSelectionTarget(SCOPE, SNAPSHOT.jobRef), snapshot: SNAPSHOT, observation: "retained" as const };
    const current = { ...retained, observation: "current" as const };
    const chain = createAutomaticEffectChain({ scope: jobScope, readScope: () => jobScope, now: () => 0, reportBlocked: vi.fn() });
    const executeContextTransition = vi.fn();
    const executor = createJobDirectoryConsequenceExecutor(ports({
      readSelectedJobTarget: () => current.target, executeContextTransition
    }));
    chain.dispatch(selectedJobLoadEffect(jobScope, retained), child =>
      executor.applySelectionChange({ ...CHANGE, detailReadInvalidated: true, detailCandidate: current }, child));
    expect(executeContextTransition).toHaveBeenCalledOnce();
    expect(executeContextTransition.mock.calls[0]?.[0].followUps).toEqual([{ kind: "load-selected-job", candidate: current }]);
  });

  it("blocks an adversarial async re-trigger while the admitted load finishes", async () => {
    const jobScope = { ...SCOPE, jobRef: SNAPSHOT.jobRef };
    const selected = { target: jobSelectionTarget(SCOPE, SNAPSHOT.jobRef), snapshot: SNAPSHOT, observation: "current" as const };
    const blocked = vi.fn();
    const chain = createAutomaticEffectChain({ scope: jobScope, readScope: () => jobScope, now: () => 0, reportBlocked: blocked });
    const executeContextTransition = vi.fn();
    const executor = createJobDirectoryConsequenceExecutor(ports({
      readSelectedJobTarget: () => selected.target, executeContextTransition
    }));
    const state = { generation: 0, settlement: Promise.resolve() };
    const attempts = vi.fn(async () => undefined);
    chain.dispatch(selectedJobLoadEffect(jobScope, selected), child => startSelectedJobLoad({
      state, chain: child, candidate: selected, publishPendingScope: vi.fn(), readCurrentJobScope: () => jobScope,
      readDetails: async (_candidate, inherited) => {
        await Promise.resolve();
        executor.applySelectionChange({ ...CHANGE, detailReadInvalidated: true, detailCandidate: selected }, inherited);
      },
      refreshProviderSelection: vi.fn(async () => undefined), refreshUploadSelection: vi.fn(async () => undefined),
      refreshAttempts: attempts, refreshResults: vi.fn(async () => undefined)
    }));
    await state.settlement;
    expect(executeContextTransition).not.toHaveBeenCalled();
    expect(blocked).toHaveBeenCalledWith("duplicate");
    expect(attempts).toHaveBeenCalledOnce();
  });

  it("blocks a repeated automatic selection transition before it cancels or resets anything", () => {
    const jobScope = { ...SCOPE, jobRef: SNAPSHOT.jobRef };
    const selected = { target: jobSelectionTarget(SCOPE, SNAPSHOT.jobRef), snapshot: SNAPSHOT, observation: "current" as const };
    const blocked = vi.fn();
    const chain = createAutomaticEffectChain({ scope: jobScope, readScope: () => jobScope, now: () => 0, reportBlocked: blocked });
    const executeContextTransition = vi.fn();
    const executor = createJobDirectoryConsequenceExecutor(ports({
      readSelectedJobTarget: () => selected.target, executeContextTransition
    }));
    chain.dispatch(selectedJobLoadEffect(jobScope, selected), child =>
      executor.applySelectionChange({ ...CHANGE, detailReadInvalidated: true, detailCandidate: selected }, child));
    expect(executeContextTransition).not.toHaveBeenCalled();
    expect(blocked).toHaveBeenCalledWith("duplicate");
  });

  it("still resets old context when a genuine Job change has a blocked follow-up", () => {
    const jobScope = { ...SCOPE, jobRef: SNAPSHOT.jobRef };
    const selected = { target: jobSelectionTarget(SCOPE, SNAPSHOT.jobRef), snapshot: SNAPSHOT, observation: "current" as const };
    const chain = createAutomaticEffectChain({ scope: jobScope, readScope: () => jobScope, now: () => 0, reportBlocked: vi.fn() });
    const executeContextTransition = vi.fn();
    const executor = createJobDirectoryConsequenceExecutor(ports({
      readSelectedJobTarget: () => selected.target, executeContextTransition
    }));
    chain.dispatch(selectedJobLoadEffect(jobScope, null), child =>
      executor.applySelectionChange({ ...CHANGE, current: selected, targetChanged: true }, child));
    expect(executeContextTransition).toHaveBeenCalledOnce();
    expect(executeContextTransition.mock.calls[0]?.[0]).toMatchObject({
      requestOwners: expect.arrayContaining(["job-read"]), followUps: []
    });
  });

  it("retains a created Job read without replacing a selection locked since the read began", () => {
    const recordCreatedJob = vi.fn(() => CHANGE);
    const executeContextTransition = vi.fn();
    const executor = createJobDirectoryConsequenceExecutor(ports({
      controller: { mergeJobSnapshot: vi.fn(() => CHANGE), recordCreatedJob,
        selectCandidate: vi.fn(() => CHANGE), selectSoleCompleteJob: vi.fn(() => undefined) },
      readJobCreate: () => COMMITTED,
      readCurrentProjectScope: () => SCOPE,
      jobSelectionChangeAllowed: () => false,
      executeContextTransition
    }));
    expect(executor.applyCommittedJobSelection(COMMITTED, RESPONSE, SCOPE, undefined))
      .toBe("selection-changed");
    expect(recordCreatedJob).toHaveBeenCalledWith(SCOPE, expect.objectContaining({ snapshot: SNAPSHOT }), "preserve");
    expect(executeContextTransition).not.toHaveBeenCalled();
  });

  it("constructs inertly and exposes a frozen command surface", () => {
    const mergeJobSnapshot = vi.fn(() => CHANGE);
    const executeContextTransition = vi.fn();

    const executor = createJobDirectoryConsequenceExecutor(ports({
      controller: {
        mergeJobSnapshot,
        recordCreatedJob: vi.fn(() => CHANGE),
        selectCandidate: vi.fn(() => CHANGE),
        selectSoleCompleteJob: vi.fn(() => undefined)
      },
      executeContextTransition
    }));

    expect(Object.isFrozen(executor)).toBe(true);
    expect(mergeJobSnapshot).not.toHaveBeenCalled();
    expect(executeContextTransition).not.toHaveBeenCalled();
  });

  it("applies an exact selection change through the selected-Job plan", () => {
    const executeContextTransition = vi.fn();
    const executor = createJobDirectoryConsequenceExecutor(ports({
      executeContextTransition
    }));

    executor.applySelectionChange(CHANGE);

    expect(executeContextTransition).toHaveBeenCalledOnce();
    expect(executeContextTransition.mock.calls[0]?.[0]).toMatchObject({
      requestOwners: [],
      consequences: [],
      followUps: []
    });
  });

  it("merges a verified snapshot before its transition and workflow observation", () => {
    const events: string[] = [];
    const snapshot = SNAPSHOT;
    const mergeJobSnapshot = vi.fn((scope, candidate: JobListItem) => {
      events.push("merge");
      expect(scope).toEqual({ ...SCOPE, jobRef: SNAPSHOT.jobRef });
      expect(candidate).toBe(snapshot);
      return CHANGE;
    });
    const executeContextTransition = vi.fn(() => events.push("transition"));
    const observe = vi.fn(() => events.push("observe"));
    const executor = createJobDirectoryConsequenceExecutor(ports({
      controller: {
        mergeJobSnapshot,
        recordCreatedJob: vi.fn(() => CHANGE),
        selectCandidate: vi.fn(() => CHANGE),
        selectSoleCompleteJob: vi.fn(() => undefined)
      },
      executeContextTransition,
      stateUpdateController: { observe },
      readCurrentProjectScope: () => SCOPE
    }));

    executor.applyVerifiedJobSnapshot(
      { ...SCOPE, jobRef: snapshot.jobRef },
      snapshot
    );

    expect(events).toEqual(["merge", "transition", "observe"]);
  });

  it("joins an exact committed Job to the directory before selecting it", () => {
    const events: string[] = [];
    const expectedSelection = jobSelectionTarget(
      SCOPE,
      requireJobRef("previous Job", "job:previous")
    );
    const recordCreatedJob = vi.fn((scope, candidate, selection) => {
      events.push("select");
      expect(scope).toBe(SCOPE);
      expect(candidate?.snapshot).toBe(SNAPSHOT);
      expect(selection).toBe("select");
      return {
        ...CHANGE,
        current: candidate,
        changed: true,
        targetChanged: true
      };
    });
    const executor = createJobDirectoryConsequenceExecutor(ports({
      controller: {
        mergeJobSnapshot: vi.fn(() => CHANGE),
        recordCreatedJob,
        selectCandidate: vi.fn(() => CHANGE),
        selectSoleCompleteJob: vi.fn(() => undefined)
      },
      readJobCreate: () => COMMITTED,
      readCurrentProjectScope: () => SCOPE,
      readSelectedJobTarget: () => ({
        ...expectedSelection,
        scope: { ...expectedSelection.scope }
      }),
      executeContextTransition: vi.fn(() => events.push("transition"))
    }));

    expect(executor.applyCommittedJobSelection(
      COMMITTED,
      RESPONSE,
      SCOPE,
      expectedSelection
    ))
      .toEqual({ kind: "applied", target: expect.anything() });

    expect(events).toEqual(["select", "transition"]);
    expect(recordCreatedJob).toHaveBeenCalledOnce();
  });

  it("returns the applied target even if transition publication replaces the selection", () => {
    const controller = createJobDirectoryController();
    let applied: ReturnType<typeof controller.read>["selected"];
    const executor = createJobDirectoryConsequenceExecutor(ports({
      controller,
      readJobCreate: () => COMMITTED,
      readCurrentProjectScope: () => SCOPE,
      executeContextTransition: () => {
        applied = controller.read().selected;
        controller.selectCandidate(undefined);
        controller.selectCandidate({ ...applied!, target: jobSelectionTarget(SCOPE, SNAPSHOT.jobRef) });
      }
    }));
    const receipt = executor.applyCommittedJobSelection(COMMITTED, RESPONSE, SCOPE, undefined);
    expect(receipt).toEqual({ kind: "applied", target: applied?.target });
    if (typeof receipt === "string") throw new Error("Expected applied selection receipt.");
    expect(receipt.target).toBe(applied?.target);
    expect(receipt.target).not.toBe(controller.read().selected?.target);
  });

  it("releases a cancelled list when opening a created Job so refresh can run again", () => {
    const controller = createJobDirectoryController();
    const pending = controller.beginListRead(SCOPE, refreshTarget(SCOPE))!;
    const cancel = vi.fn();
    const executor = createJobDirectoryConsequenceExecutor(ports({
      controller,
      retainCreatedJobs: false,
      readJobList: () => controller.read().list,
      readJobCreate: () => COMMITTED,
      readCurrentProjectScope: () => SCOPE,
      cancelJobList: cancel
    }));
    expect(executor.applyCommittedJobSelection(COMMITTED, RESPONSE, SCOPE, undefined)).toEqual({ kind: "applied", target: expect.anything() });
    expect(cancel).toHaveBeenCalledOnce();
    expect(controller.ownsListRead(pending)).toBe(false);
    expect(controller.read().selected?.snapshot.jobRef).toBe(SNAPSHOT.jobRef);
    expect(jobListReadAdmission(controller.read().list, { status: "idle" }, SCOPE).status).toBe("ready");
    expect(controller.beginListRead(SCOPE, refreshTarget(SCOPE))).toBeDefined();
  });

  it("preserves the v1a created-Job selection transition", () => {
    const events: string[] = [];
    const selectCandidate = vi.fn((candidate) => {
      events.push("select");
      return { ...CHANGE, current: candidate };
    });
    const executor = createJobDirectoryConsequenceExecutor(ports({
      retainCreatedJobs: false,
      readJobList: () => ({ status: "idle" }),
      controller: {
        mergeJobSnapshot: vi.fn(() => CHANGE),
        recordCreatedJob: vi.fn(() => CHANGE),
        selectCandidate,
        selectSoleCompleteJob: vi.fn(() => undefined)
      },
      readJobCreate: () => COMMITTED,
      readCurrentProjectScope: () => SCOPE,
      cancelJobList: vi.fn(() => events.push("cancel")),
      executeContextTransition: vi.fn(() => events.push("transition"))
    }));

    expect(executor.applyCommittedJobSelection(
      COMMITTED,
      RESPONSE,
      SCOPE,
      undefined
    )).toEqual({ kind: "applied", target: expect.anything() });
    expect(events).toEqual(["cancel", "select", "transition"]);
  });

  it("keeps exact-scope drift inert", () => {
    const driftedScopes = [
      { ...SCOPE, apiOrigin: "https://other.example.test" },
      { ...SCOPE, credentialRevision: 2 },
      { ...SCOPE, principalRef: principalRef("principal:user:other") },
      { ...SCOPE, projectRef: projectRef("project:other") }
    ];
    for (const currentScope of driftedScopes) {
      const recordCreatedJob = vi.fn(() => CHANGE);
      const executor = createJobDirectoryConsequenceExecutor(ports({
        controller: {
          mergeJobSnapshot: vi.fn(() => CHANGE),
          recordCreatedJob,
          selectCandidate: vi.fn(() => CHANGE),
          selectSoleCompleteJob: vi.fn(() => undefined)
        },
        readJobCreate: () => COMMITTED,
        readCurrentProjectScope: () => currentScope
      }));
      executor.applyCommittedJobSelection(
        COMMITTED,
        RESPONSE,
        SCOPE,
        undefined
      );
      expect(recordCreatedJob).not.toHaveBeenCalled();
    }
  });

  it("does not replace a Job selection changed during the committed read", () => {
    const originalSelection = undefined;
    const changedSelection = {
      target: { scope: SCOPE, selection: requireJobRef("other Job", "job:other") },
      snapshot: { ...SNAPSHOT, jobRef: requireJobRef("other Job", "job:other") },
      observation: "current" as const
    };
    const recordCreatedJob = vi.fn(() => CHANGE);
    const executor = createJobDirectoryConsequenceExecutor(ports({
      controller: {
        mergeJobSnapshot: vi.fn(() => CHANGE),
        recordCreatedJob,
        selectCandidate: vi.fn(() => CHANGE),
        selectSoleCompleteJob: vi.fn(() => undefined)
      },
      readJobCreate: () => COMMITTED,
      readSelectedJobTarget: () => changedSelection.target,
      readCurrentProjectScope: () => SCOPE
    }));

    expect(executor.applyCommittedJobSelection(
      COMMITTED,
      RESPONSE,
      SCOPE,
      originalSelection
    )).toBe("selection-changed");
    expect(recordCreatedJob).toHaveBeenCalledWith(
      SCOPE,
      expect.objectContaining({ snapshot: SNAPSHOT }),
      "preserve"
    );
  });

  it.each([false, true])("does not resurrect a confirmed deleted Job from an older list; already listed: %s", listed => {
    const committed = {
      status: "committed" as const,
      actorRef: SCOPE.principalRef,
      apiOrigin: SCOPE.apiOrigin,
      credentialRevision: SCOPE.credentialRevision,
      projectRef: SCOPE.projectRef,
      jobRef: SNAPSHOT.jobRef
    };
    const controller = createJobDirectoryController();
    const response = { schemaId: JOB_LIST_RESPONSE_SCHEMA_ID, projectRef: SCOPE.projectRef, jobs: [SNAPSHOT], nextCursor: null } as const;
    if (listed) controller.completeListRead(controller.beginListRead(SCOPE, refreshTarget(SCOPE))!, { status: "success", httpStatus: 200, response });
    const old = controller.beginListRead(SCOPE, refreshTarget(SCOPE))!;
    if (!listed) controller.recordCreatedJob(SCOPE, { ...selectJobSnapshot(SCOPE, SNAPSHOT)!, specification: testJobSpecification("created") }, "select");
    const requests = createSignedRequestRuntime();
    const lease = requests.begin("job-list");
    const executor = createJobDirectoryConsequenceExecutor(ports({ controller, readJobList: () => controller.read().list,
      cancelJobList: () => requests.cancel("job-list"), captureJobListCancellation: () => requests.captureCancellation("job-list") }));
    try {
      executor.applyCommittedDeletion(committed);
      controller.completeListRead(old, { status: "success", httpStatus: 200, response });
      expect(jobDirectoryItemsForScope(controller.read(), SCOPE)).toEqual([]);
      expect(lease.lease.signal.aborted).toBe(true);
      expect(controller.read().list.status).toBe("invalid");
    } finally { requests.cancelAll(); }
  });
});
