import { describe, expect, it } from "vitest";

import {
  admitSelectionTarget,
  selectionTarget
} from "../../../src/features/workspace/selection-target";
import {
  sameProjectRequestScope,
  type ProjectRequestScope
} from "../../../src/features/workspace/project-request-scope";
import { requireResourceRef } from "../../../src/api/resource-ref";

const SCOPE = {
  apiOrigin: "https://api.example.test",
  credentialRevision: 1,
  principalRef: "principal:owner",
  projectRef: requireResourceRef("test Project", "project:alpha")
} satisfies ProjectRequestScope;

describe("selection-target authority", () => {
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
    [{ ...SCOPE, principalRef: "principal:other" }, SCOPE, "selected"],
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
