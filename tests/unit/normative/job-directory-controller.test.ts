import { describe, expect, it } from "vitest";

import {
  JOB_LIST_RESPONSE_SCHEMA_ID
} from "../../../src/api/job-list";
import {
  JOB_READ_RESPONSE_SCHEMA_ID
} from "../../../src/api/job-read";
import type { JobListItem, JobListSuccess } from "../../../src/api/job-list";
import type { JobReadSuccess } from "../../../src/api/job-read";
import type { JobListCursorToken } from "../../../src/api/list-cursor-token";
import { requireJobDescription } from "../../../src/api/job-description";
import { requireJobRef } from "../../../src/api/job-ref";
import { requireOperationRef } from "../../../src/api/operation-ref";
import { principalRef, projectRef } from "../helpers/public-api-refs";
import { testJobListCursor } from "../helpers/list-cursor-token";
import { testJobSpecification } from "../helpers/job-specification";
import {
  createJobDirectoryController,
  jobDirectoryItemsForScope,
  type JobDirectoryState,
  type JobListReadAttempt
} from "../../../src/features/workspace/job-directory-controller";
import type { ProjectRequestScope } from "../../../src/features/workspace/project-request-scope";
import { refreshTarget } from "../../../src/features/workspace/page-target";
import { jobListPageTarget } from "../../../src/features/workspace/job-list-state";
import { selectJobSnapshot } from "../../../src/features/workspace/selected-job-state";

const REFRESHED_AT = "2026-08-08T09:00:00Z";

const scope = {
  apiOrigin: "https://api.example.test",
  credentialRevision: 1,
  principalRef: principalRef("principal:owner"),
  projectRef: projectRef("project:one")
} satisfies ProjectRequestScope;

function job(overrides: Partial<JobListItem> = {}): JobListItem {
  return {
    submitterRef: "principal:owner",
    analysisKindRef: "analysis_kind:test",
    createdAt: "2026-07-18T12:00:00Z",
    description: requireJobDescription("test description", "Selected Job"),
    jobRef: requireJobRef(
      "test Job",
      "job:11111111111111111111111111111111"
    ),
    operationRef: "operation:11111111-1111-4111-8111-111111111111",
    projectRef: scope.projectRef,
    requestFingerprint: `sha256:${"1".repeat(64)}`,
    specificationFingerprint: `sha256:${"2".repeat(64)}`,
    state: "open",
    ...overrides
  } as JobListItem;
}

function list(
  jobs: readonly JobListItem[],
  nextCursor: JobListCursorToken | null = null
): JobListSuccess {
  return {
    schemaId: JOB_LIST_RESPONSE_SCHEMA_ID,
    projectRef: scope.projectRef,
    jobs,
    nextCursor
  };
}

function listState(
  jobs: readonly JobListItem[],
  nextCursor: JobListCursorToken | null = null
) {
  return {
    list: {
      status: "success" as const,
      ...scope,
      httpStatus: 200 as const,
      response: list(jobs, nextCursor),
      cursorHistory: []
    },
    createdJobs: [],
    selected: undefined,
    detailRead: { status: "idle" as const }
  } satisfies JobDirectoryState;
}

function detail(jobSnapshot: JobListItem): JobReadSuccess {
  return {
    schemaId: JOB_READ_RESPONSE_SCHEMA_ID,
    job: jobSnapshot,
    specification: testJobSpecification("Job detail")
  };
}

describe("Job-directory controller", () => {
  it("distinguishes an initial detail read from an explicit refresh", () => {
    const selected = {
      ...selectJobSnapshot(scope, job())!,
      specification: testJobSpecification("Already loaded")
    };
    const controller = createJobDirectoryController({
      ...listState([selected.snapshot]),
      selected
    });

    expect(controller.beginDetailRead(selected)).toBeUndefined();
    expect(controller.beginDetailRefresh(selected.target)).toMatchObject({
      status: "running",
      candidate: selected
    });
  });

  it("does not carry refresh recency into another Project scope", () => {
    const initial = listState([job()]);
    const controller = createJobDirectoryController({
      ...initial,
      list: { ...initial.list, lastRefreshedAt: REFRESHED_AT }
    });
    const otherScope = {
      ...scope,
      projectRef: projectRef("project:other")
    };

    controller.beginListRead(otherScope, refreshTarget(otherScope));

    expect(controller.read().list).not.toHaveProperty("lastRefreshedAt");
  });

  it("atomically retains selection during a full refresh", () => {
    const selected = selectJobSnapshot(scope, job())!;
    const controller = createJobDirectoryController({
      ...listState([selected.snapshot]),
      selected
    });
    let notifications = 0;
    controller.subscribe(() => notifications++);

    const attempt = controller.beginListRead(scope, refreshTarget(scope));

    expect(attempt).toBeDefined();
    expect(Object.keys(attempt!)).toEqual(["kind", "running"]);
    expect(notifications).toBe(1);
    expect(controller.read().list.status).toBe("running");
    expect(controller.read().selected?.observation).toBe("retained");
  });

  it("does not downgrade selection during continuation", () => {
    const cursor = testJobListCursor("page-two");
    const selected = selectJobSnapshot(scope, job())!;
    const controller = createJobDirectoryController({
      ...listState([selected.snapshot], cursor),
      selected
    });

    controller.beginListRead(scope, {
      kind: "continuation",
      scope,
      cursor,
      consumedCursors: []
    });

    expect(controller.read().selected).toBe(selected);
  });

  it("keeps stale list settlements inert", () => {
    const controller = createJobDirectoryController();
    const first = controller.beginListRead(scope, refreshTarget(scope))!;
    controller.reset();
    const second = controller.beginListRead(scope, refreshTarget(scope))!;
    let notifications = 0;
    controller.subscribe(() => notifications++);

    expect(controller.completeListRead(first, {
      status: "success",
      httpStatus: 200,
      response: list([job()])
    })).toBeUndefined();
    expect(notifications).toBe(0);
    expect(controller.ownsListRead(second)).toBe(true);
  });

  it("preserves detail authority when a full refresh only retains selection", () => {
    const selected = selectJobSnapshot(scope, job())!;
    const controller = createJobDirectoryController({
      ...listState([selected.snapshot]),
      selected
    });
    const detailAttempt = controller.beginDetailRead(selected)!;

    controller.beginListRead(scope, refreshTarget(scope));

    expect(controller.read().selected?.observation).toBe("retained");
    expect(controller.ownsDetailRead(detailAttempt)).toBe(true);
  });

  it("allows detail success after a failed full refresh", () => {
    const selected = selectJobSnapshot(scope, job())!;
    const controller = createJobDirectoryController({
      ...listState([selected.snapshot]),
      selected
    });
    const detailAttempt = controller.beginDetailRead(selected)!;
    const listAttempt = controller.beginListRead(
      scope,
      refreshTarget(scope)
    )!;

    controller.completeListRead(listAttempt, {
      status: "network-error",
      message: "offline"
    });

    expect(controller.ownsDetailRead(detailAttempt)).toBe(true);
    expect(controller.recordDetailSuccess(
      detailAttempt,
      detail(selected.snapshot)
    )?.rejection).toBeNull();
    expect(controller.read().selected?.specification).toBeDefined();
    expect(controller.read().detailRead).toEqual({ status: "idle" });
  });

  it("uses the same authority for detail failure settlement", () => {
    const selected = selectJobSnapshot(scope, job())!;
    const retainedController = createJobDirectoryController({
      ...listState([selected.snapshot]),
      selected
    });
    const retainedAttempt = retainedController.beginDetailRead(selected)!;
    retainedController.beginListRead(scope, refreshTarget(scope));
    expect(retainedController.recordDetailFailure(
      retainedAttempt,
      "offline"
    )).toMatchObject({ status: "error", message: "offline" });

    const replacedController = createJobDirectoryController({
      ...listState([selected.snapshot]),
      selected
    });
    const replacedAttempt = replacedController.beginDetailRead(selected)!;
    replacedController.selectCandidate(selectJobSnapshot(scope, {
      ...selected.snapshot,
      description: requireJobDescription("new", "New snapshot")
    }));
    expect(replacedController.recordDetailFailure(
      replacedAttempt,
      "stale"
    )).toBeUndefined();
  });

  it("invalidates obsolete detail settlement after list snapshot refresh", () => {
    const selected = selectJobSnapshot(scope, job())!;
    const controller = createJobDirectoryController({
      ...listState([selected.snapshot]),
      selected
    });
    const detailAttempt = controller.beginDetailRead(selected)!;
    const listAttempt = controller.beginListRead(
      scope,
      refreshTarget(scope)
    )!;
    const refreshed = {
      ...selected.snapshot,
      description: requireJobDescription("refreshed", "Refreshed snapshot")
    };

    controller.completeListRead(listAttempt, {
      status: "success",
      httpStatus: 200,
      response: list([refreshed])
    });

    expect(controller.read().detailRead).toEqual({ status: "idle" });
    expect(controller.ownsDetailRead(detailAttempt)).toBe(false);
    expect(controller.recordDetailSuccess(
      detailAttempt,
      detail(selected.snapshot)
    )).toBeUndefined();
    expect(controller.recordDetailFailure(detailAttempt, "stale"))
      .toBeUndefined();
  });

  it("settles coherent wrappers from running-state evidence only", () => {
    const retained = job();
    const foreign = job({
      description: requireJobDescription("foreign", "Foreign Job")
    });
    const cursor = testJobListCursor("foreign-page");
    const controller = createJobDirectoryController(listState([retained]));
    const attempt = controller.beginListRead(scope, refreshTarget(scope))!;
    const forged = {
      ...attempt,
      scope: { ...scope, projectRef: projectRef("project:foreign") },
      previousResponse: list([foreign]),
      cursorHistory: [cursor],
      loadingCursor: cursor
    } as JobListReadAttempt;

    expect(controller.ownsListRead(forged)).toBe(true);
    expect(controller.completeListRead(forged, {
      status: "network-error",
      message: "offline"
    })).toBeDefined();
    expect(controller.read().list).toMatchObject({
      status: "network-error",
      projectRef: scope.projectRef,
      response: list([retained]),
      cursorHistory: []
    });
    expect(controller.read().list).not.toHaveProperty("retryCursor");
  });

  it("reconciles list and selected Job in one successful settlement", () => {
    const selected = selectJobSnapshot(scope, job())!;
    const controller = createJobDirectoryController(
      {
        ...listState([selected.snapshot]),
        selected
      },
      () => REFRESHED_AT
    );
    const attempt = controller.beginListRead(scope, refreshTarget(scope))!;
    const refreshed = job({
      description: requireJobDescription("updated", "Updated")
    });
    let notifications = 0;
    controller.subscribe(() => notifications++);

    const settlement = controller.completeListRead(attempt, {
      status: "success",
      httpStatus: 200,
      response: list([refreshed])
    });

    expect(notifications).toBe(1);
    expect(settlement?.rejection).toBeNull();
    expect(settlement?.observedJobs).toEqual([refreshed]);
    expect(controller.read().selected?.snapshot).toBe(refreshed);
    expect(controller.read().list).toMatchObject({
      lastRefreshedAt: REFRESHED_AT
    });
    expect(controller.ownsListRead(attempt)).toBe(false);
  });

  it("publishes selected and list conflict together", () => {
    const selected = selectJobSnapshot(scope, job())!;
    const controller = createJobDirectoryController({
      ...listState([selected.snapshot]),
      selected
    });
    const attempt = controller.beginListRead(scope, refreshTarget(scope))!;
    const conflicting = job({
      jobRef: requireJobRef(
        "other Job",
        "job:22222222222222222222222222222222"
      )
    });

    controller.completeListRead(attempt, {
      status: "success",
      httpStatus: 200,
      response: list([conflicting])
    });

    expect(controller.read().selected?.observation).toBe("conflicted");
    expect(controller.read().list.status).toBe("aggregation-conflict");
  });

  it("preserves retained response evidence on failed refresh", () => {
    const existing = job();
    const controller = createJobDirectoryController(listState([existing]));
    const attempt = controller.beginListRead(scope, refreshTarget(scope))!;

    controller.completeListRead(attempt, {
      status: "network-error",
      message: "offline"
    });

    expect(controller.read().list).toMatchObject({
      status: "network-error",
      response: list([existing])
    });
  });

  it("reports target changes and clears an exact detail attempt", () => {
    const first = selectJobSnapshot(scope, job())!;
    const second = selectJobSnapshot(scope, job({
      jobRef: requireJobRef(
        "second Job",
        "job:22222222222222222222222222222222"
      ),
      operationRef: requireOperationRef(
        "second operation",
        "operation:22222222-2222-4222-8222-222222222222"
      )
    }))!;
    const controller = createJobDirectoryController({
      ...listState([first.snapshot, second.snapshot]),
      selected: first
    });
    const attempt = controller.beginDetailRead(first)!;
    const change = controller.selectCandidate(second);

    expect(attempt.candidate).toBe(first);
    expect(change.targetChanged).toBe(true);
    expect(change.detailReadInvalidated).toBe(true);
    expect(controller.read().detailRead).toEqual({ status: "idle" });
  });

  it("reselects the same target without reporting a new context", () => {
    const selected = selectJobSnapshot(scope, job())!;
    const controller = createJobDirectoryController({
      ...listState([selected.snapshot]),
      selected
    });

    const change = controller.selectCandidate(
      selectJobSnapshot(scope, {
        ...selected.snapshot,
        description: requireJobDescription("updated", "Updated")
      })
    );

    expect(change.targetChanged).toBe(false);
    expect(change.changed).toBe(true);
  });

  it("selects a current list Job by raw reference in one publication", () => {
    const first = job();
    const second = job({
      jobRef: requireJobRef(
        "second Job",
        "job:22222222222222222222222222222222"
      ),
      operationRef: requireOperationRef(
        "second operation",
        "operation:22222222-2222-4222-8222-222222222222"
      )
    });
    const selected = selectJobSnapshot(scope, first)!;
    const controller = createJobDirectoryController({
      ...listState([first, second]),
      selected
    });
    const detailAttempt = controller.beginDetailRead(selected)!;
    let notifications = 0;
    controller.subscribe(() => notifications++);

    const change = controller.selectFromListRef(scope, second.jobRef);

    expect(change?.current?.snapshot).toBe(second);
    expect(change?.targetChanged).toBe(true);
    expect(change?.detailReadInvalidated).toBe(true);
    expect(controller.ownsDetailRead(detailAttempt)).toBe(false);
    expect(notifications).toBe(1);
  });

  it("keeps a created Job switchable while pagination catches up", () => {
    const existing = job();
    const created = job({
      jobRef: requireJobRef(
        "created Job",
        "job:22222222222222222222222222222222"
      ),
      operationRef: requireOperationRef(
        "created operation",
        "operation:22222222-2222-4222-8222-222222222222"
      )
    });
    const cursor = testJobListCursor("page-two");
    const controller = createJobDirectoryController(
      listState([existing], cursor)
    );
    const attempt = controller.beginListRead(scope, {
      kind: "continuation",
      scope,
      cursor,
      consumedCursors: []
    })!;
    const runningList = controller.read().list;
    const candidate = {
      ...selectJobSnapshot(scope, created)!,
      specification: testJobSpecification("created Job")
    };

    expect(controller.recordCreatedJob(scope, candidate, "select")?.current?.snapshot)
      .toBe(created);
    expect(controller.read().list).toBe(runningList);
    expect(controller.ownsListRead(attempt)).toBe(true);
    expect(jobDirectoryItemsForScope(controller.read(), scope))
      .toEqual([created, existing]);
    const updatedCreated = {
      ...created,
      description: requireJobDescription("updated", "Updated created Job")
    };
    controller.mergeJobSnapshot(scope, updatedCreated);
    expect(controller.read().list).toMatchObject({ status: "invalid", retryCursor: cursor });
    expect(controller.ownsListRead(attempt)).toBe(false);
    expect(jobDirectoryItemsForScope(controller.read(), scope))
      .toEqual([updatedCreated, existing]);

    controller.completeListRead(attempt, {
      status: "success",
      httpStatus: 200,
      response: list([created])
    });

    expect(jobDirectoryItemsForScope(controller.read(), scope))
      .toEqual([updatedCreated, existing]);
    const retry = controller.beginListRead(scope, jobListPageTarget(controller.read().list)!)!;
    controller.completeListRead(retry, { status: "success", httpStatus: 200, response: list([updatedCreated]) });
    expect(controller.read().createdJobs).toEqual([{
      kind: "pin",
      scope,
      jobRef: updatedCreated.jobRef
    }]);
    controller.selectFromListRef(scope, existing.jobRef);
    expect(controller.selectFromListRef(
      scope,
      updatedCreated.jobRef
    )?.current?.snapshot).toBe(updatedCreated);
  });

  it("keeps an unlisted created Job current across a stale full refresh", () => {
    const existing = job();
    const created = job({
      jobRef: requireJobRef(
        "created Job",
        "job:22222222222222222222222222222222"
      ),
      operationRef: requireOperationRef(
        "created operation",
        "operation:22222222-2222-4222-8222-222222222222"
      )
    });
    const selected = selectJobSnapshot(scope, existing)!;
    const controller = createJobDirectoryController({
      ...listState([existing]),
      selected
    });
    const attempt = controller.beginListRead(scope, refreshTarget(scope))!;
    const selectionBeforeRecord = controller.read().selected;
    controller.recordCreatedJob(scope, {
      ...selectJobSnapshot(scope, created)!,
      specification: testJobSpecification("created Job")
    }, "preserve");

    expect(controller.read().selected).toBe(selectionBeforeRecord);
    expect(controller.selectFromListRef(scope, created.jobRef)?.current)
      .toMatchObject({ snapshot: created, observation: "current" });
    const staleCursor = testJobListCursor("page-two");
    controller.completeListRead(attempt, {
      status: "success",
      httpStatus: 200,
      response: list([], staleCursor)
    });
    const staleContinuation = controller.beginListRead(scope, {
      kind: "continuation",
      scope,
      cursor: staleCursor,
      consumedCursors: []
    })!;
    controller.completeListRead(staleContinuation, {
      status: "success",
      httpStatus: 200,
      response: list([])
    });

    expect(controller.read().selected).toMatchObject({
      snapshot: created,
      observation: "current"
    });
    expect(jobDirectoryItemsForScope(controller.read(), scope))
      .toEqual([created]);

    const laterRefresh = controller.beginListRead(
      scope,
      refreshTarget(scope)
    )!;
    const laterCursor = testJobListCursor("page-two");
    controller.completeListRead(laterRefresh, {
      status: "success",
      httpStatus: 200,
      response: list([], laterCursor)
    });
    const laterContinuation = controller.beginListRead(scope, {
      kind: "continuation",
      scope,
      cursor: laterCursor,
      consumedCursors: []
    })!;
    controller.completeListRead(laterContinuation, {
      status: "success",
      httpStatus: 200,
      response: list([])
    });

    expect(controller.read().selected?.observation).toBe("retained");
    expect(controller.selectFromListRef(scope, created.jobRef)?.current)
      .toMatchObject({ snapshot: created, observation: "retained" });
  });

  it.each([
    ["the same reference changes identity", job({
      jobRef: requireJobRef(
        "created Job",
        "job:22222222222222222222222222222222"
      ),
      operationRef: requireOperationRef(
        "conflicting operation",
        "operation:33333333-3333-4333-8333-333333333333"
      )
    })],
    ["another reference claims its operation", job({
      jobRef: requireJobRef(
        "conflicting Job",
        "job:33333333333333333333333333333333"
      ),
      operationRef: requireOperationRef(
        "created operation",
        "operation:22222222-2222-4222-8222-222222222222"
      )
    })]
  ])("rejects created-Job list conflict when %s", (_reason, conflicting) => {
    const existing = job();
    const created = job({
      jobRef: requireJobRef(
        "created Job",
        "job:22222222222222222222222222222222"
      ),
      operationRef: requireOperationRef(
        "created operation",
        "operation:22222222-2222-4222-8222-222222222222"
      )
    });
    const controller = createJobDirectoryController(listState([existing]));
    controller.recordCreatedJob(scope, {
      ...selectJobSnapshot(scope, created)!,
      specification: testJobSpecification("created Job")
    }, "preserve");
    const attempt = controller.beginListRead(scope, refreshTarget(scope))!;

    controller.completeListRead(attempt, {
      status: "success",
      httpStatus: 200,
      response: list([conflicting])
    });

    expect(controller.read().list.status).toBe("aggregation-conflict");
    expect(jobDirectoryItemsForScope(controller.read(), scope))
      .toEqual([created, existing]);
  });

  it("derives retained observation for raw selection during refresh", () => {
    const snapshot = job();
    const controller = createJobDirectoryController(listState([snapshot]));
    controller.beginListRead(scope, refreshTarget(scope));

    const change = controller.selectFromListRef(scope, snapshot.jobRef);

    expect(change?.current?.snapshot).toBe(snapshot);
    expect(change?.current?.observation).toBe("retained");
  });

  it("keeps the same raw selection stable while exposing its detail candidate", () => {
    const snapshot = job();
    const selected = selectJobSnapshot(scope, snapshot)!;
    const controller = createJobDirectoryController({
      ...listState([snapshot]),
      selected
    });
    let notifications = 0;
    controller.subscribe(() => notifications++);

    const change = controller.selectFromListRef(scope, snapshot.jobRef);

    expect(change).toEqual(expect.objectContaining({
      changed: false,
      targetChanged: false,
      detailReadInvalidated: false,
      detailCandidate: selected
    }));
    expect(notifications).toBe(0);
  });

  it("keeps rejected raw selections inert", () => {
    const snapshot = job();
    const controller = createJobDirectoryController(listState([snapshot]));
    let notifications = 0;
    controller.subscribe(() => notifications++);
    const missing = requireJobRef(
      "missing Job",
      "job:33333333333333333333333333333333"
    );
    const driftedScopes: readonly ProjectRequestScope[] = [
      { ...scope, apiOrigin: "https://other.example.test" },
      { ...scope, credentialRevision: 2 },
      { ...scope, principalRef: principalRef("principal:other") },
      { ...scope, projectRef: projectRef("project:other") }
    ];

    expect(controller.selectFromListRef(scope, missing)).toBeUndefined();
    for (const drifted of driftedScopes) {
      expect(
        controller.selectFromListRef(drifted, snapshot.jobRef)
      ).toBeUndefined();
    }
    expect(notifications).toBe(0);
  });

  it("admits and settles only the exact detail attempt", () => {
    const selected = selectJobSnapshot(scope, job())!;
    const controller = createJobDirectoryController({
      ...listState([selected.snapshot]),
      selected
    });
    const attempt = controller.beginDetailRead(selected)!;
    let notifications = 0;
    controller.subscribe(() => notifications++);
    expect(controller.ownsDetailRead(attempt)).toBe(true);

    const settlement = controller.recordDetailSuccess(attempt, detail(
      selected.snapshot
    ));

    expect(settlement?.rejection).toBeNull();
    expect(controller.read().selected?.specification).toBeDefined();
    expect(controller.read().detailRead).toEqual({ status: "idle" });
    expect(notifications).toBe(1);
    expect(controller.ownsDetailRead(attempt)).toBe(false);
    expect(controller.recordDetailSuccess(
      attempt,
      detail(selected.snapshot)
    )).toBeUndefined();
    expect(controller.recordDetailFailure(attempt, "duplicate"))
      .toBeUndefined();
    expect(notifications).toBe(1);
  });

  it("keeps stale detail success and failure inert", () => {
    const selected = selectJobSnapshot(scope, job())!;
    const controller = createJobDirectoryController({
      ...listState([selected.snapshot]),
      selected
    });
    const attempt = controller.beginDetailRead(selected)!;
    controller.reset();
    let notifications = 0;
    controller.subscribe(() => notifications++);

    expect(controller.recordDetailSuccess(attempt, detail(selected.snapshot)))
      .toBeUndefined();
    expect(controller.recordDetailFailure(attempt, "stale")).toBeUndefined();
    expect(notifications).toBe(0);
  });

  it("classifies wrong-Job and conflicting detail responses", () => {
    const selected = selectJobSnapshot(scope, job())!;
    const controller = createJobDirectoryController({
      ...listState([selected.snapshot]),
      selected
    });
    const wrong = controller.beginDetailRead(selected)!;
    const wrongSettlement = controller.recordDetailSuccess(wrong, detail(job({
      jobRef: requireJobRef(
        "wrong Job",
        "job:33333333333333333333333333333333"
      ),
      operationRef: requireOperationRef(
        "wrong operation",
        "operation:33333333-3333-4333-8333-333333333333"
      )
    })));
    expect(wrongSettlement?.rejection?.cause).toBe("malformed-response");

    const conflict = controller.beginDetailRead(selected)!;
    const conflictSettlement = controller.recordDetailSuccess(
      conflict,
      detail(job({
        operationRef: requireOperationRef(
          "conflict operation",
          "operation:44444444-4444-4444-8444-444444444444"
        )
      }))
    );
    expect(conflictSettlement?.rejection?.cause).toBe("aggregation-conflict");
  });

  it.each(["refresh", "continuation"] as const)("retains a confirmed snapshot and pagination while interrupting an older %s", kind => {
    const original = job();
    const cursor = testJobListCursor("pending");
    const controller = createJobDirectoryController({ ...listState([original], cursor), selected: selectJobSnapshot(scope, original) });
    const pending = controller.beginListRead(scope, kind === "refresh" ? refreshTarget(scope) : jobListPageTarget(controller.read().list)!)!;
    const updated = { ...original, description: requireJobDescription("updated", "Saved while reading") };
    controller.mergeJobSnapshot(scope, updated);
    const accepted = controller.read();
    expect(accepted.list).toMatchObject({ status: "invalid", response: { jobs: [updated], nextCursor: cursor } });
    expect(accepted.selected?.snapshot).toBe(updated);
    expect(controller.ownsListRead(pending)).toBe(false);
    if (kind === "continuation") expect(accepted.list).toMatchObject({ retryCursor: cursor });
    controller.completeListRead(pending, { status: "success", httpStatus: 200, response: list([original]) });
    expect(controller.read()).toBe(accepted);
    expect(controller.beginListRead(scope, refreshTarget(scope))).toBeDefined();
  });

  it("interrupts an initial unknown list without losing a confirmed created-Job update", () => {
    const controller = createJobDirectoryController();
    const old = controller.beginListRead(scope, refreshTarget(scope))!;
    const created = job();
    controller.recordCreatedJob(scope, { ...selectJobSnapshot(scope, created)!, specification: testJobSpecification("created") }, "select");
    const updated = { ...created, description: requireJobDescription("saved", "Saved before first list") };
    controller.mergeJobSnapshot(scope, updated);
    expect(controller.read().list).toMatchObject({ status: "invalid" });
    expect("response" in controller.read().list).toBe(false);
    expect(jobDirectoryItemsForScope(controller.read(), scope)).toEqual([updated]);
    controller.completeListRead(old, { status: "success", httpStatus: 200, response: list([created]) });
    expect(jobDirectoryItemsForScope(controller.read(), scope)).toEqual([updated]);
    expect(controller.beginListRead(scope, refreshTarget(scope))).toBeDefined();
  });

  it("merges a verified snapshot atomically", () => {
    const selected = selectJobSnapshot(scope, job())!;
    const controller = createJobDirectoryController({
      ...listState([selected.snapshot]),
      selected
    });
    const updated = job({
      description: requireJobDescription("updated", "Updated")
    });
    const merge = controller.mergeJobSnapshot(scope, updated);
    expect(merge.changed).toBe(true);
    const mergedList = controller.read().list;
    if (mergedList.status !== "success") {
      throw new Error("Expected a successful retained Job list.");
    }
    expect(mergedList.response.jobs[0]).toBe(updated);
    expect(controller.read().selected?.snapshot).toBe(updated);
  });

  it("retains continuation lineage when deleting a Job outside the loaded page", () => {
    const retained = job();
    const deleted = job({ jobRef: requireJobRef("unseen Job", "job:unseen"), operationRef: requireOperationRef("unseen operation", "operation:unseen") });
    const cursor = testJobListCursor("page-two");
    const controller = createJobDirectoryController(listState([retained], cursor));
    const old = controller.beginListRead(scope, jobListPageTarget(controller.read().list)!)!;
    controller.removeJob(scope, deleted.jobRef);
    expect(controller.read().list).toMatchObject({ status: "invalid", response: { jobs: [retained], nextCursor: cursor }, retryCursor: cursor });
    controller.completeListRead(old, { status: "success", httpStatus: 200, response: list([deleted]) });
    expect(jobDirectoryItemsForScope(controller.read(), scope)).toEqual([retained]);
    expect(controller.beginListRead(scope, jobListPageTarget(controller.read().list)!)).toBeDefined();
  });

  it("resets the compound model in one publication", () => {
    const controller = createJobDirectoryController(listState([job()]));
    let notifications = 0;
    controller.subscribe(() => notifications++);

    const reset = controller.reset();

    expect(notifications).toBe(1);
    expect(reset).toEqual({
      list: { status: "idle" },
      createdJobs: [],
      selected: undefined,
      detailRead: { status: "idle" }
    });
  });

  it("selects the sole complete Job as a separate transition", () => {
    const sole = job();
    const controller = createJobDirectoryController(listState([sole]));

    const change = controller.selectSoleCompleteJob();

    expect(change?.current?.snapshot).toBe(sole);
    expect(change?.targetChanged).toBe(true);
  });

  it("does not expose generic publication or revision", () => {
    const controller = createJobDirectoryController();

    expect("publish" in controller).toBe(false);
    expect("revise" in controller).toBe(false);
  });
});

it("retains accepted Job records on an equal refresh", () => {
  const initial = listState([job()]);
  const controller = createJobDirectoryController(initial);
  const refresh = controller.beginListRead(scope, refreshTarget(scope))!;
  expect(refresh.running.response).toBe(initial.list.response);
  controller.completeListRead(refresh, { status: "success", httpStatus: 200,
    response: list(initial.list.response.jobs.map(item => ({ ...item }))) });
  const state = controller.read().list;
  if (state.status === "idle") throw new Error("Expected accepted Jobs.");
  expect(state.response?.jobs).toBe(initial.list.response.jobs);
});

it("retains selected Job content across observation status changes", () => {
  const snapshot = job();
  const selected = { ...selectJobSnapshot(scope, snapshot)!, specification: testJobSpecification("Loaded") };
  const controller = createJobDirectoryController({ ...listState([snapshot]), selected });
  const refresh = controller.beginListRead(scope, refreshTarget(scope))!;
  controller.completeListRead(refresh, { status: "success", httpStatus: 200,
    response: list([{ ...snapshot }]) });
  expect(controller.read().selected?.snapshot).toBe(snapshot);
  expect(controller.read().selected?.specification).toBe(selected.specification);
});
