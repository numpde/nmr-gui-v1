import { principalRef, projectRef } from "../helpers/public-api-refs";
import { describe, expect, it } from "vitest";

import {
  admitSelectionTarget,
  selectionTarget
} from "../../../src/features/workspace/selection-target";
import {
  admittedProjectRequestScope,
  sameProjectRequestScope,
  type ProjectRequestScope
} from "../../../src/features/workspace/project-request-scope";
import { credentialRequestScope } from "../../../src/features/workspace/credential-request-scope";
import { jobRequestScope } from "../../../src/features/workspace/job-request-scope";
import { requireJobRef } from "../../../src/api/job-ref";

const SCOPE = {
  apiOrigin: "https://api.example.test",
  credentialRevision: 1,
  principalRef: principalRef("principal:owner"),
  projectRef: projectRef("project:alpha")
} satisfies ProjectRequestScope;

describe("selection-target authority", () => {
  it("cannot be retargeted after publication", () => {
    expect(Object.isFrozen(selectionTarget(SCOPE, "selected"))).toBe(true);
  });

  it("freezes each admitted request-scope projection", () => {
    const credentialScope = credentialRequestScope(
      SCOPE.apiOrigin,
      SCOPE.credentialRevision,
      SCOPE.principalRef
    );
    const projectScope = admittedProjectRequestScope(credentialScope, {
      scope: credentialScope!,
      selection: SCOPE.projectRef
    });
    const jobScope = jobRequestScope(
      projectScope!,
      requireJobRef("test Job", "job:one")
    );

    expect(Object.isFrozen(credentialScope)).toBe(true);
    expect(Object.isFrozen(projectScope)).toBe(true);
    expect(Object.isFrozen(jobScope)).toBe(true);
  });

  it("returns canonical published selection evidence", () => {
    const published = selectionTarget(SCOPE, "selected");
    expect(admitSelectionTarget(
      published,
      { ...SCOPE },
      selectionTarget({ ...SCOPE }, "selected"),
      sameProjectRequestScope
    )).toBe(published);
  });

  it.each([
    [SCOPE, { ...SCOPE, credentialRevision: 2 }, "selected"],
    [{ ...SCOPE, principalRef: principalRef("principal:other") }, SCOPE, "selected"],
    [SCOPE, SCOPE, "other"]
  ] as const)("rejects stale scope or value", (candidateScope, currentScope, value) => {
    expect(admitSelectionTarget(
      selectionTarget(SCOPE, "selected"),
      currentScope,
      selectionTarget(candidateScope, value),
      sameProjectRequestScope
    )).toBeUndefined();
  });

  it("scopes clearing like every other selection", () => {
    const published = selectionTarget(SCOPE, null);
    expect(admitSelectionTarget(
      published,
      SCOPE,
      selectionTarget(SCOPE, null),
      sameProjectRequestScope
    )).toBe(published);
  });
});
