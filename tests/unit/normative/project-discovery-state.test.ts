import { describe, expect, it } from "vitest";

import { requireResourceRef } from "../../../src/api/resource-ref";
import {
  admitProjectSelection,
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
const PROJECT_REF = requireResourceRef("test Project", "project:alpha");
const CURSOR = testProjectListCursor("page_two");

function state(): Extract<ProjectDiscoveryState, { status: "success" }> {
  return {
    status: "success",
    ...SCOPE,
    httpStatus: 200,
    projects: [{ projectRef: PROJECT_REF }],
    nextCursor: CURSOR
  };
}

describe("Project discovery authority", () => {
  it("publishes pages and selections from one credential scope", () => {
    expect(projectPageTarget(state())).toEqual({
      kind: "continuation",
      scope: SCOPE,
      cursor: CURSOR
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
    expect(projectSelectionTarget(
      state(),
      requireResourceRef("missing Project", "project:missing")
    )).toBeUndefined();
    expect(admitProjectSelection(state(), {
      ...SCOPE,
      credentialRevision: 2
    }, selected)).toBeUndefined();
    expect(projectPageTarget(
      runningProjectDiscovery(SCOPE, state().projects, CURSOR)
    )).toBeUndefined();
  });
});
