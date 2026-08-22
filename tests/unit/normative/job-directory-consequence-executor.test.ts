import { describe, expect, it, vi } from "vitest";

import { JOB_READ_RESPONSE_SCHEMA_ID } from "../../../src/api/contract";
import { requireJobRef } from "../../../src/api/job-ref";
import type { JobListItem } from "../../../src/api/job-list";
import type { JobCreateWorkflow } from "../../../src/features/workspace/job-create-workflow";
import type { JobDirectorySelectionChange } from "../../../src/features/workspace/job-directory-controller";
import { jobSelectionTarget } from "../../../src/features/workspace/job-request-scope";
import {
  createJobDirectoryConsequenceExecutor,
  type JobDirectoryConsequenceExecutorPorts
} from "../../../src/features/workspace/job-directory-consequence-executor";
import { jobSnapshot } from "../helpers/job-snapshot";
import { testJobSpecification } from "../helpers/job-specification";
import { principalRef, projectRef } from "../helpers/public-api-refs";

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
    selectCandidate: vi.fn(() => CHANGE),
    selectSoleCompleteJob: vi.fn(() => undefined),
    ...controllerOverrides
  };
  return {
    descriptionUpdateController: { reconcileObservation: vi.fn() },
    cancellationController: { reconcileListObservation: vi.fn() },
    stateUpdateController: { observe: vi.fn() },
    readCurrentProjectScope: unused,
    readSelectedJobTarget: () => undefined,
    readJobCreate: unused,
    readJobList: unused,
    readJobDescriptionUpdate: unused,
    cancelJobList: vi.fn(),
    executeContextTransition: vi.fn(),
    ...portOverrides,
    controller
  };
}

describe("Job-directory consequence executor", () => {
  it("constructs inertly and exposes a frozen command surface", () => {
    const mergeJobSnapshot = vi.fn(() => CHANGE);
    const executeContextTransition = vi.fn();

    const executor = createJobDirectoryConsequenceExecutor(ports({
      controller: {
        mergeJobSnapshot,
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
      transition: null,
      requestOwners: [],
      consequences: [],
      followUps: []
    });
  });

  it("merges a verified snapshot before its transition and workflow observation", () => {
    const events: string[] = [];
    const snapshot = SNAPSHOT;
    const mergeJobSnapshot = vi.fn((candidate: JobListItem) => {
      events.push("merge");
      expect(candidate).toBe(snapshot);
      return CHANGE;
    });
    const executeContextTransition = vi.fn(() => events.push("transition"));
    const observe = vi.fn(() => events.push("observe"));
    const executor = createJobDirectoryConsequenceExecutor(ports({
      controller: {
        mergeJobSnapshot,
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

  it("admits an exact committed workflow and cancels the list before selection", () => {
    const events: string[] = [];
    const expectedSelection = jobSelectionTarget(
      SCOPE,
      requireJobRef("previous Job", "job:previous")
    );
    const selectCandidate = vi.fn((candidate) => {
      events.push("select");
      expect(candidate?.snapshot).toBe(SNAPSHOT);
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
        selectCandidate,
        selectSoleCompleteJob: vi.fn(() => undefined)
      },
      readJobCreate: () => COMMITTED,
      readCurrentProjectScope: () => SCOPE,
      readSelectedJobTarget: () => ({
        ...expectedSelection,
        scope: { ...expectedSelection.scope }
      }),
      cancelJobList: vi.fn(() => events.push("cancel")),
      executeContextTransition: vi.fn(() => events.push("transition"))
    }));

    expect(executor.applyCommittedJobSelection(
      COMMITTED,
      RESPONSE,
      expectedSelection
    ))
      .toBe("applied");

    expect(events).toEqual(["cancel", "select", "transition"]);
    expect(selectCandidate).toHaveBeenCalledOnce();
  });

  it("keeps stale or cross-Project committed observations inert", () => {
    const cancelJobList = vi.fn();
    const selectCandidate = vi.fn(() => CHANGE);
    const executor = createJobDirectoryConsequenceExecutor(ports({
      controller: {
        mergeJobSnapshot: vi.fn(() => CHANGE),
        selectCandidate,
        selectSoleCompleteJob: vi.fn(() => undefined)
      },
      readJobCreate: () => COMMITTED,
      readCurrentProjectScope: () => ({
        ...SCOPE,
        projectRef: projectRef("project:other")
      }),
      cancelJobList
    }));

    executor.applyCommittedJobSelection({ ...COMMITTED }, RESPONSE, undefined);
    executor.applyCommittedJobSelection(COMMITTED, RESPONSE, undefined);

    expect(cancelJobList).not.toHaveBeenCalled();
    expect(selectCandidate).not.toHaveBeenCalled();
  });

  it("does not replace a Job selection changed during the committed read", () => {
    const originalSelection = undefined;
    const changedSelection = {
      target: { scope: SCOPE, selection: requireJobRef("other Job", "job:other") },
      snapshot: { ...SNAPSHOT, jobRef: requireJobRef("other Job", "job:other") },
      observation: "current" as const
    };
    const selectCandidate = vi.fn(() => CHANGE);
    const executor = createJobDirectoryConsequenceExecutor(ports({
      controller: {
        mergeJobSnapshot: vi.fn(() => CHANGE),
        selectCandidate,
        selectSoleCompleteJob: vi.fn(() => undefined)
      },
      readJobCreate: () => COMMITTED,
      readSelectedJobTarget: () => changedSelection.target,
      readCurrentProjectScope: () => SCOPE
    }));

    expect(executor.applyCommittedJobSelection(
      COMMITTED,
      RESPONSE,
      originalSelection
    )).toBe("selection-changed");
    expect(selectCandidate).not.toHaveBeenCalled();
  });

  it("cancels only a same-Project list before merging a cancellation snapshot", () => {
    const order: string[] = [];
    const mergeJobSnapshot = vi.fn((snapshot: JobListItem) => {
      order.push("merge");
      expect(snapshot).toBe(SNAPSHOT);
      return CHANGE;
    });
    const observe = vi.fn(() => order.push("observe"));
    const executor = createJobDirectoryConsequenceExecutor(ports({
      controller: {
        mergeJobSnapshot,
        selectCandidate: vi.fn(() => CHANGE),
        selectSoleCompleteJob: vi.fn(() => undefined)
      },
      readJobList: () => ({
        ...SCOPE,
        status: "running",
        response: null,
        cursorHistory: []
      }),
      cancelJobList: vi.fn(() => order.push("cancel")),
      executeContextTransition: vi.fn(() => order.push("transition")),
      stateUpdateController: { observe }
    }));

    executor.applyCancellationConsequence({
      kind: "merge-job-snapshot",
      scope: SCOPE,
      snapshot: SNAPSHOT
    });

    expect(order).toEqual(["cancel", "merge", "transition", "observe"]);
    expect(observe).toHaveBeenCalledWith(
      { ...SCOPE, jobRef: SNAPSHOT.jobRef },
      SNAPSHOT
    );

    const crossProjectCancel = vi.fn();
    const crossProjectMerge = vi.fn(() => CHANGE);
    const crossProject = createJobDirectoryConsequenceExecutor(ports({
      controller: {
        mergeJobSnapshot: crossProjectMerge,
        selectCandidate: vi.fn(() => CHANGE),
        selectSoleCompleteJob: vi.fn(() => undefined)
      },
      readJobList: () => ({
        ...SCOPE,
        projectRef: projectRef("project:other"),
        status: "running",
        response: null,
        cursorHistory: []
      }),
      cancelJobList: crossProjectCancel
    }));
    crossProject.applyCancellationConsequence({
      kind: "merge-job-snapshot",
      scope: SCOPE,
      snapshot: SNAPSHOT
    });
    expect(crossProjectCancel).not.toHaveBeenCalled();
    expect(crossProjectMerge).toHaveBeenCalledWith(SNAPSHOT);

    const none = createJobDirectoryConsequenceExecutor(ports());
    none.applyCancellationConsequence({ kind: "none" });
  });
});
