import { describe, expect, it } from "vitest";

import {
  admitReadTarget,
  pageTarget,
  refreshTarget
} from "../../../src/features/workspace/page-target";
import {
  sameProjectRequestScope,
  type ProjectRequestScope
} from "../../../src/features/workspace/project-request-scope";
import { requireResourceRef } from "../../../src/api/resource-ref";

const SCOPE = {
  apiOrigin: "https://api.example.test",
  credentialRevision: 3,
  principalRef: "principal:owner",
  projectRef: requireResourceRef("test Project", "project:alpha")
} satisfies ProjectRequestScope;

describe("page-target authority", () => {
  it("issues only a concrete continuation", () => {
    expect(pageTarget(SCOPE, "next")).toEqual({
      kind: "continuation",
      scope: SCOPE,
      cursor: "next"
    });
    expect(pageTarget(SCOPE, null)).toBeUndefined();
    expect(pageTarget(undefined, "next")).toBeUndefined();
  });

  it.each([
    [{ ...SCOPE, apiOrigin: "https://other.example.test" }, "next"],
    [{ ...SCOPE, credentialRevision: 4 }, "next"],
    [{ ...SCOPE, principalRef: "principal:other" }, "next"],
    [{ ...SCOPE, projectRef: requireResourceRef("other Project", "project:other") }, "next"],
    [SCOPE, "other"]
  ] as const)("rejects a capability that differs from published authority", (scope, cursor) => {
    const published = pageTarget(SCOPE, "next");
    expect(admitReadTarget(
      published,
      SCOPE,
      { kind: "continuation", scope, cursor },
      false,
      sameProjectRequestScope
    )).toBeUndefined();
  });

  it("returns the canonical published capability", () => {
    const published = pageTarget(SCOPE, "next");
    expect(admitReadTarget(
      published,
      { ...SCOPE },
      { kind: "continuation", scope: { ...SCOPE }, cursor: "next" },
      false,
      sameProjectRequestScope
    )).toBe(published);
  });

  it.each([
    { ...SCOPE, apiOrigin: "https://other.example.test" },
    { ...SCOPE, credentialRevision: 4 },
    { ...SCOPE, principalRef: "principal:other" },
    { ...SCOPE, projectRef: requireResourceRef("other current Project", "project:other") }
  ])("rejects a published capability outside the current scope", (currentScope) => {
    const published = pageTarget(SCOPE, "next");
    expect(admitReadTarget(
      published,
      currentScope,
      published!,
      false,
      sameProjectRequestScope
    )).toBeUndefined();
  });

  it("admits a scoped refresh only while the read is not running", () => {
    const candidate = refreshTarget(SCOPE);
    expect(admitReadTarget(
      undefined,
      { ...SCOPE },
      candidate,
      false,
      sameProjectRequestScope
    )).toEqual(candidate);
    expect(admitReadTarget(
      undefined,
      SCOPE,
      refreshTarget({ ...SCOPE, credentialRevision: 2 }),
      false,
      sameProjectRequestScope
    )).toBeUndefined();
    expect(admitReadTarget(
      undefined,
      SCOPE,
      candidate,
      true,
      sameProjectRequestScope
    )).toBeUndefined();
  });
});
