import { describe, expect, it } from "vitest";

import { PROJECT_LIST_RESPONSE_SCHEMA_ID } from "../../../src/api/contract";
import type { ProjectListItem } from "../../../src/api/project-list";
import type { ProjectListCursorToken } from "../../../src/api/list-cursor-token";
import { principalRef, projectRef } from "../helpers/public-api-refs";
import {
  createProjectDirectoryController,
  type ProjectDirectoryReadAttempt,
  type ProjectDirectoryState
} from "../../../src/features/workspace/project-directory-controller";
import type { CredentialRequestScope } from "../../../src/features/workspace/credential-request-scope";
import { refreshTarget } from "../../../src/features/workspace/page-target";
import { projectSelectionTarget } from "../../../src/features/workspace/project-discovery-state";
import { testProjectListCursor } from "../helpers/list-cursor-token";

const REFRESHED_AT = "2026-08-08T09:00:00Z";

const SCOPE = {
  apiOrigin: "https://api.example.test",
  credentialRevision: 1,
  principalRef: principalRef("principal:owner")
} satisfies CredentialRequestScope;
const OTHER_SCOPE = { ...SCOPE, credentialRevision: 2 };
const ALPHA = projectRef("project:alpha");
const BETA = projectRef("project:beta");
const CURSOR = testProjectListCursor("page_two");

function success(
  projects: readonly ProjectListItem[],
  nextCursor: ProjectListCursorToken | null
) {
  return {
    status: "success" as const,
    httpStatus: 200 as const,
    response: {
      schemaId: PROJECT_LIST_RESPONSE_SCHEMA_ID,
      projects,
      nextCursor
    }
  };
}

function completeState(projects: readonly ProjectListItem[]): ProjectDirectoryState {
  return {
    discovery: {
      status: "success",
      ...SCOPE,
      httpStatus: 200,
      projects,
      cursorHistory: [],
      nextCursor: null
    },
    selection: undefined
  };
}

describe("ProjectDirectoryController", () => {
  it("does not carry refresh recency into another credential scope", () => {
    const controller = createProjectDirectoryController({
      discovery: {
        status: "success",
        ...SCOPE,
        httpStatus: 200,
        projects: [{ projectRef: ALPHA }],
        cursorHistory: [],
        nextCursor: null,
        lastRefreshedAt: REFRESHED_AT
      },
      selection: undefined
    });

    controller.beginRead(OTHER_SCOPE, refreshTarget(OTHER_SCOPE));

    expect(controller.read().discovery).not.toHaveProperty("lastRefreshedAt");
  });

  it("publishes refresh and automatic sole selection atomically", () => {
    const controller = createProjectDirectoryController(
      undefined,
      () => REFRESHED_AT
    );
    let notifications = 0;
    controller.subscribe(() => notifications++);
    const attempt = controller.beginRead(SCOPE, refreshTarget(SCOPE));
    expect(attempt).toBeDefined();
    expect(Object.keys(attempt!)).toEqual(["kind", "running"]);
    expect(notifications).toBe(1);

    const settlement = controller.completeRead(
      attempt!,
      success([{ projectRef: ALPHA }], null),
      { allowAutomaticSelectionChange: true }
    );

    expect(settlement?.selection.changed).toBe(true);
    expect(notifications).toBe(2);
    expect(controller.ownsRead(attempt!)).toBe(false);
    expect(controller.completeRead(
      attempt!,
      success([{ projectRef: ALPHA }], null),
      { allowAutomaticSelectionChange: true }
    )).toBeUndefined();
    expect(notifications).toBe(2);
    expect(controller.read().selection).toEqual({
      scope: SCOPE,
      selection: ALPHA
    });
    expect(controller.read().discovery).toMatchObject({
      lastRefreshedAt: REFRESHED_AT
    });
  });

  it("preserves selection on incomplete discovery and when automatic changes are disabled", () => {
    const selected = projectSelectionTarget(completeState([{ projectRef: ALPHA }]).discovery, ALPHA)!;
    const controller = createProjectDirectoryController({
      ...completeState([{ projectRef: ALPHA }]),
      selection: selected
    });
    const attempt = controller.beginRead(SCOPE, refreshTarget(SCOPE));
    expect(attempt).toBeDefined();
    expect(controller.completeRead(
      attempt!,
      success([{ projectRef: BETA }], CURSOR),
      { allowAutomaticSelectionChange: true }
    )?.selection.changed).toBe(false);
    expect(controller.read().selection).toBe(selected);

    const continuation = controller.beginRead(SCOPE, {
      kind: "continuation",
      scope: SCOPE,
      cursor: CURSOR,
      consumedCursors: []
    });
    expect(continuation).toBeDefined();
    const second = controller.completeRead(
      continuation!,
      success([{ projectRef: BETA }], null),
      { allowAutomaticSelectionChange: false }
    );
    expect(second?.selection.changed).toBe(false);
    expect(controller.read().selection).toBe(selected);
  });

  it("clears a missing non-null selection only after complete discovery", () => {
    const selected = projectSelectionTarget(completeState([{ projectRef: ALPHA }]).discovery, ALPHA)!;
    const controller = createProjectDirectoryController({
      ...completeState([{ projectRef: ALPHA }]),
      selection: selected
    });
    const attempt = controller.beginRead(SCOPE, refreshTarget(SCOPE));
    expect(attempt).toBeDefined();
    expect(controller.completeRead(
      attempt!,
      success([{ projectRef: BETA }], null),
      { allowAutomaticSelectionChange: true }
    )?.selection.current).toEqual({ scope: SCOPE, selection: null });
  });

  it("rejects stale settlement and does not notify subscribers", () => {
    const controller = createProjectDirectoryController();
    let notifications = 0;
    controller.subscribe(() => notifications++);
    const first = controller.beginRead(SCOPE, refreshTarget(SCOPE));
    expect(first).toBeDefined();
    controller.reset();
    const second = controller.beginRead(SCOPE, refreshTarget(SCOPE));
    expect(second).toBeDefined();
    const before = notifications;
    expect(controller.completeRead(
      { ...first!, running: { ...first!.running } },
      success([{ projectRef: ALPHA }], null),
      { allowAutomaticSelectionChange: true }
    )).toBeUndefined();
    expect(notifications).toBe(before);
    expect(controller.ownsRead(first!)).toBe(false);
    expect(controller.ownsRead(second!)).toBe(true);
  });

  it("settles coherent wrappers from running-state evidence only", () => {
    const controller = createProjectDirectoryController(
      completeState([{ projectRef: ALPHA }])
    );
    const attempt = controller.beginRead(SCOPE, refreshTarget(SCOPE))!;
    const forged = {
      ...attempt,
      scope: OTHER_SCOPE,
      previousProjects: [{ projectRef: BETA }],
      cursorHistory: [CURSOR],
      loadingCursor: CURSOR
    } as ProjectDirectoryReadAttempt;

    expect(controller.ownsRead(forged)).toBe(true);
    expect(controller.completeRead(forged, {
      status: "network-error",
      message: "offline"
    }, { allowAutomaticSelectionChange: true })).toBeDefined();
    expect(controller.read().discovery).toMatchObject({
      status: "network-error",
      ...SCOPE,
      projects: [{ projectRef: ALPHA }],
      cursorHistory: []
    });
    expect(controller.read().discovery).not.toHaveProperty("retryCursor");
  });

  it("requires current scope and admitted directory evidence for explicit selection", () => {
    const controller = createProjectDirectoryController();
    expect(controller.select(SCOPE, { scope: SCOPE, selection: ALPHA })).toBeUndefined();
    const attempt = controller.beginRead(SCOPE, refreshTarget(SCOPE));
    expect(attempt).toBeDefined();
    controller.completeRead(attempt!, success([{ projectRef: ALPHA }], null), {
      allowAutomaticSelectionChange: false
    });
    const firstSelection = controller.select(SCOPE, { scope: SCOPE, selection: ALPHA });
    expect(firstSelection?.changed).toBe(true);
    const equivalent = controller.read().selection;
    expect(controller.select(SCOPE, { scope: SCOPE, selection: ALPHA })).toBeUndefined();
    expect(controller.select(OTHER_SCOPE, { scope: OTHER_SCOPE, selection: ALPHA })).toBeUndefined();
    expect(controller.read().selection).toBe(equivalent);
  });

  it("selects raw refs from one current directory snapshot", () => {
    const controller = createProjectDirectoryController(
      completeState([{ projectRef: ALPHA }, { projectRef: BETA }])
    );
    let notifications = 0;
    controller.subscribe(() => notifications++);

    expect(controller.selectRef(SCOPE, ALPHA)).toMatchObject({
      previous: undefined,
      current: { scope: SCOPE, selection: ALPHA },
      changed: true
    });
    expect(notifications).toBe(1);
    expect(controller.selectRef(SCOPE, ALPHA)).toBeUndefined();
    expect(controller.selectRef(SCOPE, projectRef("project:missing"))).toBeUndefined();
    for (const drifted of [
      { ...SCOPE, apiOrigin: "https://other.example.test" },
      { ...SCOPE, credentialRevision: 2 },
      { ...SCOPE, principalRef: principalRef("principal:other") }
    ]) {
      expect(controller.selectRef(drifted, BETA)).toBeUndefined();
    }
    expect(notifications).toBe(1);

    expect(controller.selectRef(SCOPE, null)).toMatchObject({
      previous: { scope: SCOPE, selection: ALPHA },
      current: { scope: SCOPE, selection: null },
      changed: true
    });
    expect(notifications).toBe(2);
  });

  it("admits raw refs from incomplete discovery evidence", () => {
    const controller = createProjectDirectoryController({
      discovery: {
        status: "success",
        ...SCOPE,
        httpStatus: 200,
        projects: [{ projectRef: ALPHA }],
        cursorHistory: [],
        nextCursor: CURSOR
      },
      selection: undefined
    });
    expect(controller.selectRef(SCOPE, ALPHA)?.changed).toBe(true);
    expect(controller.selectRef(SCOPE, BETA)).toBeUndefined();
  });

  it("preserves an explicit null selection instead of auto-selecting", () => {
    const controller = createProjectDirectoryController();
    const attempt = controller.beginRead(SCOPE, refreshTarget(SCOPE));
    controller.completeRead(attempt!, success([{ projectRef: ALPHA }], null), {
      allowAutomaticSelectionChange: false
    });
    const change = controller.select(SCOPE, { scope: SCOPE, selection: null });
    expect(change?.changed).toBe(true);
    const refresh = controller.beginRead(SCOPE, refreshTarget(SCOPE));
    controller.completeRead(refresh!, success([{ projectRef: BETA }], null), {
      allowAutomaticSelectionChange: true
    });
    expect(controller.read().selection).toEqual({
      scope: SCOPE,
      selection: null
    });
  });

  it("resets once and keeps an idempotent reset inert", () => {
    const controller = createProjectDirectoryController();
    let notifications = 0;
    controller.subscribe(() => notifications++);
    const attempt = controller.beginRead(SCOPE, refreshTarget(SCOPE));
    controller.completeRead(attempt!, success([{ projectRef: ALPHA }], null), {
      allowAutomaticSelectionChange: true
    });
    const beforeReset = notifications;
    expect(controller.reset()).toEqual({ discovery: { status: "idle" }, selection: undefined });
    expect(notifications).toBe(beforeReset + 1);
    controller.reset();
    expect(notifications).toBe(beforeReset + 1);
    expect("publish" in controller).toBe(false);
    expect("revise" in controller).toBe(false);
  });
});
