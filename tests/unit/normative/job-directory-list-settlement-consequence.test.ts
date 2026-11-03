import { describe, expect, it, vi } from "vitest";

import {
  JOB_LIST_RESPONSE_SCHEMA_ID
} from "../../../src/api/job-list";
import { requireJobRef } from "../../../src/api/job-ref";
import type { JobListItem } from "../../../src/api/job-list";
import type { JobDirectorySelectionChange } from "../../../src/features/workspace/job-directory-controller";
import {
  createJobDirectoryConsequenceExecutor,
  type JobDirectoryConsequenceExecutorPorts
} from "../../../src/features/workspace/job-directory-consequence-executor";
import type { JobDescriptionUpdateState } from "../../../src/features/workspace/job-description-update-state";
import type { JobListState } from "../../../src/features/workspace/job-list-state";
import type { ProjectRequestScope } from "../../../src/features/workspace/project-request-scope";
import { jobSnapshot } from "../helpers/job-snapshot";
import { principalRef, projectRef } from "../helpers/public-api-refs";
import { createAutomaticEffectChain, type AutomaticEffectChain } from "../../../src/features/workspace/automatic-effect-chain";

const SCOPE = Object.freeze({
  apiOrigin: "https://api.example.test",
  credentialRevision: 1,
  principalRef: principalRef("principal:user:owner"),
  projectRef: projectRef("project:one")
}) satisfies ProjectRequestScope;
const OBSERVED_JOB = jobSnapshot({
  jobRef: requireJobRef("observed Job", "job:observed"),
  projectRef: SCOPE.projectRef
});
const RETAINED_JOB = jobSnapshot({
  jobRef: requireJobRef("retained Job", "job:retained"),
  projectRef: SCOPE.projectRef
});

function selectionChange(): JobDirectorySelectionChange {
  return Object.freeze({
    previous: undefined,
    current: undefined,
    changed: false,
    targetChanged: false,
    enteredConflict: false,
    detailReadInvalidated: false,
    detailCandidate: null
  });
}

function successfulList(jobs: readonly JobListItem[]): JobListState {
  return Object.freeze({
    ...SCOPE,
    status: "success",
    httpStatus: 200,
    response: Object.freeze({
      schemaId: JOB_LIST_RESPONSE_SCHEMA_ID,
      projectRef: SCOPE.projectRef,
      jobs,
      nextCursor: null
    }),
    cursorHistory: []
  });
}

function createHarness(
  descriptionUpdate: JobDescriptionUpdateState = { status: "idle" },
  initialSelection: JobDirectorySelectionChange = selectionChange()
) {
  const order: string[] = [];
  const soleSelection = selectionChange();
  let currentList: JobListState = successfulList([RETAINED_JOB]);
  let transitionCount = 0;
  const executeContextTransition = vi.fn<
    JobDirectoryConsequenceExecutorPorts["executeContextTransition"]
  >(() => {
    order.push(transitionCount++ === 0 ? "initial-selection" : "sole-selection");
  });
  const readJobList = vi.fn(() => {
    order.push("list-reread");
    return currentList;
  });
  const readJobDescriptionUpdate = vi.fn(() => {
    order.push("description-reread");
    return descriptionUpdate;
  });
  const reconcileObservation = vi.fn<
    JobDirectoryConsequenceExecutorPorts[
      "descriptionUpdateController"
    ]["reconcileObservation"]
  >(() => {
    order.push("description-observation");
    return undefined;
  });
  const reconcileListObservation = vi.fn<
    JobDirectoryConsequenceExecutorPorts[
      "cancellationController"
    ]["reconcileListObservation"]
  >(() => {
    order.push("cancellation-observation");
    return { status: "idle" as const };
  });
  const selectSoleCompleteJob = vi.fn(() => {
    order.push("sole-selection-query");
    return soleSelection;
  });
  const ports = {
    readJobList,
    readJobDescriptionUpdate,
    descriptionUpdateController: { reconcileObservation },
    cancellationController: { reconcileListObservation },
    stateUpdateController: { observe: vi.fn() },
    controller: {
      mergeJobSnapshot: vi.fn(() => selectionChange()),
      removeJob: vi.fn(() => selectionChange()),
      recordCreatedJob: vi.fn(() => selectionChange()),
      selectCandidate: vi.fn(() => selectionChange()),
      selectSoleCompleteJob
    },
    readCurrentProjectScope: vi.fn(() => SCOPE),
    readSelectedJobState: vi.fn(() => undefined),
    jobSelectionChangeAllowed: () => true,
    readSelectedJobTarget: vi.fn(() => {
      throw new Error("Selected Job is not read by list settlement.");
    }),
    readJobCreate: vi.fn(() => {
      throw new Error("Job-create state is not read by list settlement.");
    }),
      cancelJobList: vi.fn(),
    captureJobListCancellation: () => vi.fn(),
      retainCreatedJobs: true,
    executeContextTransition
  } satisfies JobDirectoryConsequenceExecutorPorts;
  const consequence = createJobDirectoryConsequenceExecutor(ports);
  const apply = (
    observedJobs: readonly JobListItem[] = [OBSERVED_JOB],
    fullRefreshComplete = true,
    chain?: AutomaticEffectChain
  ) => consequence.applyJobListSettlement(Object.freeze({
    scope: SCOPE,
    settlement: Object.freeze({
      rejection: null,
      observedJobs,
      fullRefreshComplete,
      selection: initialSelection
    })
  }), chain);
  return {
    consequence,
    apply,
    order,
    initialSelection,
    soleSelection,
    setCurrentList: (state: JobListState) => {
      currentList = state;
    },
    executeContextTransition,
    readJobList,
    readJobDescriptionUpdate,
    reconcileObservation,
    reconcileListObservation,
    selectSoleCompleteJob
  };
}

describe("Job-directory list-settlement consequence", () => {
  it("keeps both selection consequences in the list read's causal chain", () => {
    const harness = createHarness();
    const chain = createAutomaticEffectChain({ scope: SCOPE, readScope: () => SCOPE, now: () => 0, reportBlocked: vi.fn() });
    harness.apply([OBSERVED_JOB], true, chain);
    expect(harness.executeContextTransition).toHaveBeenCalledTimes(2);
    expect(harness.executeContextTransition.mock.calls[0]?.[1]).toBe(chain);
    expect(harness.executeContextTransition.mock.calls[1]?.[1]).toBe(chain);
  });

  it("constructs an inert frozen command boundary", () => {
    const harness = createHarness();

    expect(Object.isFrozen(harness.consequence)).toBe(true);
    expect(harness.executeContextTransition).not.toHaveBeenCalled();
    expect(harness.readJobList).not.toHaveBeenCalled();
    expect(harness.readJobDescriptionUpdate).not.toHaveBeenCalled();
  });

  it("applies selection before current observations and sole selection", () => {
    const saved = {
      status: "saved" as const,
      jobRef: OBSERVED_JOB.jobRef,
      description: OBSERVED_JOB.description
    };
    const harness = createHarness(saved);
    const observedJobs = Object.freeze([OBSERVED_JOB]);

    harness.apply(observedJobs);

    expect(harness.order).toEqual([
      "initial-selection",
      "list-reread",
      "description-reread",
      "description-observation",
      "cancellation-observation",
      "sole-selection-query",
      "sole-selection"
    ]);
    expect(harness.executeContextTransition).toHaveBeenCalledTimes(2);
    expect(harness.reconcileObservation).toHaveBeenCalledWith(
      saved,
      {
        apiOrigin: SCOPE.apiOrigin,
        actorRef: SCOPE.principalRef,
        projectRef: SCOPE.projectRef,
        jobRef: OBSERVED_JOB.jobRef
      },
      OBSERVED_JOB.description
    );
    const cancellationCall = harness.reconcileListObservation.mock.calls[0];
    expect(cancellationCall?.[0]).toBe(SCOPE);
    expect(cancellationCall?.[1]).toBe(observedJobs);
    expect(cancellationCall?.[2]).toBe(true);
  });

  it("preserves a nontrivial selection change in the exact transition plan", () => {
    const initialSelection = Object.freeze({
      ...selectionChange(),
      changed: true,
      targetChanged: true,
      detailReadInvalidated: true
    });
    const harness = createHarness({ status: "idle" }, initialSelection);

    harness.apply();

    const plan = harness.executeContextTransition.mock.calls[0]?.[0];
    expect(plan).toMatchObject({
      consequences: expect.arrayContaining([
        { kind: "reset-job-provider-selection", reason: "job-change" },
        { kind: "clear-resolved-job-description-update" },
        { kind: "clear-job-cancellation-feedback-outside-current-scope" }
      ])
    });
    expect(plan?.requestOwners).toContain("job-provider-selection-read");
    expect(plan?.requestOwners).toContain("job-description-update");
  });

  it("stops after the post-selection reread when the list is not successful", () => {
    const harness = createHarness();
    harness.setCurrentList({ status: "idle" });

    harness.apply();

    expect(harness.order).toEqual(["initial-selection", "list-reread"]);
    expect(harness.readJobDescriptionUpdate).not.toHaveBeenCalled();
    expect(harness.reconcileListObservation).not.toHaveBeenCalled();
    expect(harness.selectSoleCompleteJob).not.toHaveBeenCalled();
  });

  it("uses only current-response Jobs as description observations", () => {
    const saved = {
      status: "saved" as const,
      jobRef: RETAINED_JOB.jobRef,
      description: RETAINED_JOB.description
    };
    const harness = createHarness(saved);

    const observedJobs = Object.freeze([OBSERVED_JOB]);
    harness.apply(observedJobs);

    expect(harness.reconcileObservation).not.toHaveBeenCalled();
    const cancellationCall = harness.reconcileListObservation.mock.calls[0];
    expect(cancellationCall?.[0]).toBe(SCOPE);
    expect(cancellationCall?.[1]).toBe(observedJobs);
    expect(cancellationCall?.[2]).toBe(true);
  });

  it("reconciles an exact unconfirmed description candidate", () => {
    const unconfirmed = {
      status: "unconfirmed" as const,
      apiOrigin: SCOPE.apiOrigin,
      actorRef: SCOPE.principalRef,
      projectRef: SCOPE.projectRef,
      jobRef: OBSERVED_JOB.jobRef,
      description: OBSERVED_JOB.description,
      message: "Awaiting observation."
    };
    const harness = createHarness(unconfirmed);

    harness.apply();

    expect(harness.reconcileObservation.mock.calls[0]?.[0]).toBe(unconfirmed);
  });

  it.each([
    { status: "idle" as const },
    {
      status: "observed" as const,
      attemptedDescription: "Requested",
      jobRef: OBSERVED_JOB.jobRef,
      message: "Observed."
    },
    {
      status: "invalid" as const,
      failure: { kind: "input-validation" as const },
      jobRef: OBSERVED_JOB.jobRef,
      attemptedDescription: "Invalid",
      message: "Invalid."
    },
    {
      status: "preparing" as const,
      apiOrigin: SCOPE.apiOrigin,
      actorRef: SCOPE.principalRef,
      projectRef: SCOPE.projectRef,
      jobRef: OBSERVED_JOB.jobRef,
      description: OBSERVED_JOB.description
    },
    {
      status: "running" as const,
      apiOrigin: SCOPE.apiOrigin,
      actorRef: SCOPE.principalRef,
      projectRef: SCOPE.projectRef,
      jobRef: OBSERVED_JOB.jobRef,
      description: OBSERVED_JOB.description
    },
    {
      status: "not-tracked" as const,
      apiOrigin: SCOPE.apiOrigin,
      actorRef: SCOPE.principalRef,
      projectRef: SCOPE.projectRef,
      jobRef: OBSERVED_JOB.jobRef,
      description: OBSERVED_JOB.description,
      message: "Not tracked."
    }
  ])("does not reconcile a $status description state", (state) => {
    const harness = createHarness(state);

    harness.apply();

    expect(harness.reconcileObservation).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    "passes fullRefreshComplete=%s without recomputation",
    (fullRefreshComplete) => {
      const harness = createHarness();

      harness.apply([OBSERVED_JOB], fullRefreshComplete);

      expect(harness.reconcileListObservation).toHaveBeenCalledWith(
        SCOPE,
        [OBSERVED_JOB],
        fullRefreshComplete
      );
    }
  );
});
