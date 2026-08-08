import { describe, expect, it } from "vitest";

import type { AnalysisProviderListItem } from "../../../src/api/analysis-provider-list";
import {
  createAnalysisProviderController,
  type AnalysisProviderReadAttempt
} from "../../../src/features/workspace/analysis-provider-controller";
import type { AnalysisProviderRequestScope } from "../../../src/features/workspace/analysis-provider-request-scope";
import { analysisKindRef, principalRef, projectRef, providerRef } from "../helpers/public-api-refs";
import { refreshTarget } from "../../../src/features/workspace/page-target";
import { testAnalysisProviderListCursor } from "../helpers/list-cursor-token";

const REFRESHED_AT = "2026-08-08T09:00:00Z";

const SCOPE = {
  apiOrigin: "https://api.example.test",
  credentialRevision: 1,
  principalRef: principalRef("principal:owner"),
  projectRef: projectRef("project:alpha"),
  analysisKindRef: analysisKindRef("predict")
} satisfies AnalysisProviderRequestScope;
const CURSOR = testAnalysisProviderListCursor("bmV4dA");

function provider(ref: string): AnalysisProviderListItem {
  return {
    providerRef: providerRef(ref),
    displayName: ref,
    providerDescription: "Description",
    offeringDescription: "Offering",
    lastHelloAt: "2026-07-30T09:00:00Z"
  };
}

function success(
  providers: readonly AnalysisProviderListItem[],
  nextCursor: ReturnType<typeof testAnalysisProviderListCursor> | null = null
) {
  return {
    status: "success" as const,
    httpStatus: 200 as const,
    response: { providers, nextCursor }
  };
}

describe("AnalysisProviderController", () => {
  it("does not carry refresh recency into another provider scope", () => {
    const controller = createAnalysisProviderController({
      status: "success",
      httpStatus: 200,
      ...SCOPE,
      providers: [],
      cursorHistory: [],
      nextCursor: null,
      lastRefreshedAt: REFRESHED_AT
    });
    const otherScope = {
      ...SCOPE,
      analysisKindRef: analysisKindRef("other")
    };

    controller.beginRead(otherScope, refreshTarget(otherScope));

    expect(controller.read()).not.toHaveProperty("lastRefreshedAt");
  });

  it("owns exact opaque attempts and retains continuation pages", () => {
    const controller = createAnalysisProviderController(
      undefined,
      () => REFRESHED_AT
    );
    const first = controller.beginRead(SCOPE, refreshTarget(SCOPE))!;
    expect(Object.keys(first)).toEqual(["kind", "running"]);
    expect(controller.ownsRead(first, SCOPE)).toBe(true);
    controller.completeRead(first, SCOPE, success([provider("provider:one")], CURSOR));
    expect(controller.read()).toMatchObject({ lastRefreshedAt: REFRESHED_AT });
    const page = controller.beginRead(SCOPE, {
      kind: "continuation",
      scope: SCOPE,
      cursor: CURSOR,
      consumedCursors: []
    })!;
    expect(controller.completeRead(page, SCOPE, success([provider("provider:two")]))?.state).toMatchObject({
      status: "success",
      providers: [{ providerRef: "provider:one" }, { providerRef: "provider:two" }],
      cursorHistory: [CURSOR]
    });
    expect(controller.read()).toMatchObject({ lastRefreshedAt: REFRESHED_AT });
  });

  it("ignores forged outer attempt and scope properties", () => {
    const foreign = createAnalysisProviderController()
      .beginRead(SCOPE, refreshTarget(SCOPE))!;
    const controller = createAnalysisProviderController();
    const active = controller.beginRead(SCOPE, refreshTarget(SCOPE))!;
    const forgedAttempt = {
      ...active,
      attempt: foreign.running.attempt
    } as AnalysisProviderReadAttempt;
    expect(controller.ownsRead(forgedAttempt, SCOPE)).toBe(true);
    expect(controller.completeRead(
      forgedAttempt,
      SCOPE,
      success([provider("provider:attempt")])
    )).toBeDefined();

    const scopedController = createAnalysisProviderController();
    const scoped = scopedController.beginRead(SCOPE, refreshTarget(SCOPE))!;
    const forgedScope = {
      ...scoped,
      scope: { ...SCOPE, projectRef: projectRef("project:foreign") }
    } as AnalysisProviderReadAttempt;
    expect(scopedController.ownsRead(forgedScope, SCOPE)).toBe(true);
    expect(scopedController.completeRead(
      forgedScope,
      SCOPE,
      success([provider("provider:scope")])
    )).toBeDefined();
  });

  it("projects providers only for the exact published scope", () => {
    const controller = createAnalysisProviderController();
    expect(controller.itemsForScope(SCOPE)).toEqual([]);
    const attempt = controller.beginRead(SCOPE, refreshTarget(SCOPE))!;
    controller.completeRead(attempt, SCOPE, success([provider("provider:one")]));
    const published = controller.read();
    expect(published.status).toBe("success");
    if (published.status !== "success") throw new Error("Expected success.");
    expect(controller.itemsForScope(SCOPE)).toBe(published.providers);
    for (const drifted of [
      { ...SCOPE, apiOrigin: "https://other.example.test" },
      { ...SCOPE, credentialRevision: 2 },
      { ...SCOPE, principalRef: principalRef("principal:other") },
      { ...SCOPE, projectRef: projectRef("project:other") },
      { ...SCOPE, analysisKindRef: analysisKindRef("other") }
    ]) {
      expect(controller.itemsForScope(drifted)).toEqual([]);
    }
  });

  it("throws when owned settlement disagrees with policy", () => {
    const running = {
      status: "running" as const,
      ...SCOPE,
      providers: [],
      cursorHistory: [],
      get attempt() {
        return Object.freeze({ kind: "analysis-provider-discovery" as const });
      }
    };
    const controller = createAnalysisProviderController(running);
    expect(() => controller.completeRead(
      { kind: "refresh", running },
      SCOPE,
      success([])
    )).toThrow(
      "AnalysisProviderController policy rejected an owned read settlement."
    );
  });

  it("ignores a malformed stale attempt before deriving its scope", () => {
    const controller = createAnalysisProviderController();
    controller.beginRead(SCOPE, refreshTarget(SCOPE));
    const stale = {
      running: { status: "running" }
    } as unknown as AnalysisProviderReadAttempt;
    expect(controller.ownsRead(stale, SCOPE)).toBe(false);
    expect(controller.completeRead(stale, SCOPE, success([]))).toBeUndefined();
  });

  it("stales on provider-scope drift and does not notify", () => {
    const controller = createAnalysisProviderController();
    let notifications = 0;
    controller.subscribe(() => notifications++);
    const attempt = controller.beginRead(SCOPE, refreshTarget(SCOPE))!;
    const before = notifications;
    const drifted = { ...SCOPE, analysisKindRef: analysisKindRef("other") };
    expect(controller.ownsRead(attempt, drifted)).toBe(false);
    expect(controller.completeRead(attempt, drifted, success([provider("provider:late")]))).toBeUndefined();
    expect(notifications).toBe(before);
  });

  it("rejects a repeated cursor and supersedes an older refresh", () => {
    const first = testAnalysisProviderListCursor("Zmlyc3Q");
    const second = testAnalysisProviderListCursor("c2Vjb25k");
    const controller = createAnalysisProviderController({
      status: "success",
      httpStatus: 200,
      ...SCOPE,
      providers: [],
      cursorHistory: [first],
      nextCursor: second
    });
    const older = controller.beginRead(SCOPE, {
      kind: "continuation",
      scope: SCOPE,
      cursor: second,
      consumedCursors: [first]
    })!;
    const newer = controller.beginRead(SCOPE, refreshTarget(SCOPE))!;
    expect(controller.completeRead(older, SCOPE, success([provider("provider:old")]))).toBeUndefined();
    const settled = controller.completeRead(newer, SCOPE, success([provider("provider:new")]));
    expect(settled?.state).toMatchObject({ status: "success", providers: [{ providerRef: "provider:new" }] });
  });

  it("resets idempotently and exposes no generic mutation", () => {
    const controller = createAnalysisProviderController();
    let notifications = 0;
    controller.subscribe(() => notifications++);
    controller.reset();
    expect(notifications).toBe(0);
    const attempt = controller.beginRead(SCOPE, refreshTarget(SCOPE))!;
    controller.completeRead(attempt, SCOPE, success([]));
    const before = notifications;
    controller.reset();
    controller.reset();
    expect(notifications).toBe(before + 1);
    expect("publish" in controller).toBe(false);
    expect("revise" in controller).toBe(false);
  });

  it("makes a reset and a newer refresh stale without extra settlement notifications", () => {
    const controller = createAnalysisProviderController();
    let notifications = 0;
    controller.subscribe(() => notifications++);
    const first = controller.beginRead(SCOPE, refreshTarget(SCOPE))!;
    controller.reset();
    const second = controller.beginRead(SCOPE, refreshTarget(SCOPE))!;
    const before = notifications;
    expect(controller.completeRead(first, SCOPE, success([provider("provider:old")]))).toBeUndefined();
    expect(notifications).toBe(before);
    expect(controller.completeRead(second, SCOPE, success([provider("provider:new")]))).toBeDefined();
  });
});
