import { describe, expect, it } from "vitest";

import { PROJECT_LIST_RESPONSE_SCHEMA_ID } from "../../../src/api/contract";
import { requireProjectRef } from "../../../src/api/project-ref";
import {
  admitProjectSelection,
  projectItemsForScope,
  projectDiscoveryRefreshRunning,
  projectDiscoveryUpdateFromResult,
  projectPageTarget,
  projectSelectionTarget,
  runningProjectDiscovery,
  type ProjectDiscoveryState
} from "../../../src/features/workspace/project-discovery-state";
import type { CredentialRequestScope } from "../../../src/features/workspace/credential-request-scope";
import { testProjectListCursor } from "../helpers/list-cursor-token";

const SCOPE = {
  apiOrigin: "https://api.example.test",
  credentialRevision: 1,
  principalRef: "principal:owner"
} satisfies CredentialRequestScope;
const PROJECT_REF = requireProjectRef("test Project", "project:alpha");
const CURSOR = testProjectListCursor("page_two");

function state(): Extract<ProjectDiscoveryState, { status: "success" }> {
  return {
    status: "success",
    ...SCOPE,
    httpStatus: 200,
    projects: [{ projectRef: PROJECT_REF }],
    cursorHistory: [],
    nextCursor: CURSOR
  };
}

describe("Project discovery authority", () => {
  it("distinguishes an authority-replacing refresh from retained pagination", () => {
    expect(projectDiscoveryRefreshRunning(
      runningProjectDiscovery(SCOPE, state().projects, [])
    )).toBe(true);
    expect(projectDiscoveryRefreshRunning(
      runningProjectDiscovery(SCOPE, state().projects, [], CURSOR)
    )).toBe(false);
  });

  it("publishes pages and selections from one credential scope", () => {
    expect(projectPageTarget(state())).toEqual({
      kind: "continuation",
      scope: SCOPE,
      cursor: CURSOR,
      consumedCursors: []
    });
    const selected = projectSelectionTarget(state(), PROJECT_REF)!;
    expect(admitProjectSelection(state(), SCOPE, selected)).toEqual(selected);
    expect(projectSelectionTarget(state(), null)).toEqual({
      scope: SCOPE,
      selection: null
    });
  });

  it("rejects unknown membership, changed scope, and running pages", () => {
    const selected = projectSelectionTarget(state(), PROJECT_REF)!;
    expect(projectItemsForScope(state(), SCOPE)).toEqual(state().projects);
    expect(projectSelectionTarget(
      state(),
      requireProjectRef("missing Project", "project:missing")
    )).toBeUndefined();
    expect(admitProjectSelection(state(), {
      ...SCOPE,
      credentialRevision: 2
    }, selected)).toBeUndefined();
    expect(projectPageTarget(
      runningProjectDiscovery(SCOPE, state().projects, [], CURSOR)
    )).toBeUndefined();
    expect(projectItemsForScope(state(), {
      ...SCOPE,
      credentialRevision: 2
    })).toEqual([]);
  });

  it("owns page aggregation and retained failure state", () => {
    expect(projectDiscoveryUpdateFromResult({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: PROJECT_LIST_RESPONSE_SCHEMA_ID,
        projects: [
          { projectRef: PROJECT_REF },
          { projectRef: requireProjectRef("next Project", "project:next") }
        ],
        nextCursor: null
      }
    }, SCOPE, state().projects, [], CURSOR)).toMatchObject({
      state: {
        status: "success",
        projects: [
          { projectRef: PROJECT_REF },
          { projectRef: "project:next" }
        ]
      },
      rejection: null
    });
    expect(projectDiscoveryUpdateFromResult({
      status: "network-error",
      message: "Safe failure."
    }, SCOPE, state().projects, [], CURSOR)).toMatchObject({
      state: {
        status: "network-error",
        projects: state().projects,
        retryCursor: CURSOR
      },
      rejection: null
    });
  });

  it("rejects a continuation cursor cycle", () => {
    expect(projectDiscoveryUpdateFromResult({
      status: "success",
      httpStatus: 200,
      response: {
        schemaId: PROJECT_LIST_RESPONSE_SCHEMA_ID,
        projects: [],
        nextCursor: CURSOR
      }
    }, SCOPE, state().projects, [], CURSOR)).toMatchObject({
      state: {
        status: "malformed-success",
        cursorHistory: [],
        retryCursor: CURSOR
      },
      rejection: {
        cause: "malformed-response",
        responseStatus: 200
      }
    });
  });
});
