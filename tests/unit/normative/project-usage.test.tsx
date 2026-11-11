// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ProjectUsage as Usage } from "../../../src/api/project-usage";
import { ProjectUsage } from "../../../src/features/workspace/ProjectUsage";
import { createProjectUsageController } from "../../../src/features/workspace/project-usage-controller";
import type { ProjectRequestScope } from "../../../src/features/workspace/project-request-scope";
import type { ProjectUsageSource } from "../../../src/features/workspace/workspace-view";
import { principalRef, projectRef } from "../helpers/public-api-refs";

const scope: ProjectRequestScope = {
  apiOrigin: "https://api.example.test", credentialRevision: 1,
  principalRef: principalRef("principal:usage-reader"), projectRef: projectRef("project:usage")
};
const quota = { used: "0", limit: "100", limit_source: "deployment_default" } as const;
const usage: Usage = {
  schema_id: "nmr.project.usage.response.v1",
  measured_at: "2026-11-11T12:00:00Z", project_ref: scope.projectRef,
  resources: {
    retained_jobs: { ...quota, used: "9007199254740993", limit: "9223372036854775807" },
    retained_uploads: quota, reserved_upload_bytes: quota, retained_operation_receipts: quota,
    memberships: quota, analysis_entitlements: quota
  }
};
const exactQuantity = "9,007,199,254,740,993 / 9,223,372,036,854,775,807";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function mountUsage() {
  const controller = createProjectUsageController();
  const source: ProjectUsageSource = { read: controller.read, subscribe: controller.subscribe };
  const refresh = vi.fn();
  const view = render(<ProjectUsage scope={scope} source={source} refresh={refresh} />);
  const publishUsage = () => act(() => {
    const attempt = controller.begin(scope);
    if (attempt === undefined) throw new Error("Expected a fresh usage read.");
    controller.complete(attempt, scope, { status: "success", response: usage });
  });
  return { controller, source, refresh, view, publishUsage, user: userEvent.setup() };
}

describe("ProjectUsage read-only subscription", () => {
  it("requests refresh through its command and renders owner-published updates without a parent rerender", async () => {
    const { controller, refresh, user } = mountUsage();
    await user.click(screen.getByRole("button", { name: "Usage" }));
    expect(refresh).toHaveBeenCalledOnce();
    expect(controller.read()).toEqual({ status: "idle" });
    let attempt: ReturnType<typeof controller.begin>;
    act(() => { attempt = controller.begin(scope); });
    expect(screen.getByRole("status").textContent).toBe("Loading usage.");
    act(() => {
      if (attempt === undefined) throw new Error("Expected a pending usage read.");
      controller.complete(attempt, scope, { status: "success", response: usage });
    });
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByTitle(exactQuantity)).toBeDefined();
  });

  it("keeps the last snapshot during refresh and reports failure alongside it", async () => {
    const { controller, publishUsage, user, view } = mountUsage();
    publishUsage();
    await user.click(screen.getByRole("button", { name: "Usage" }));
    let attempt: ReturnType<typeof controller.begin>;
    act(() => { attempt = controller.begin(scope); });
    expect(screen.getByTitle(exactQuantity)).toBeDefined();
    expect(view.container.querySelector('[aria-busy="true"]')).not.toBeNull();
    act(() => {
      if (attempt === undefined) throw new Error("Expected a pending usage read.");
      controller.complete(attempt, scope, { status: "invalid", message: "Usage could not be refreshed." });
    });
    expect(screen.getByRole("alert").textContent).toBe(
      "Usage could not be refreshed. The previous snapshot is still shown."
    );
    expect(screen.getByTitle(exactQuantity)).toBeDefined();
    expect(view.container.querySelector('[aria-busy="true"]')).toBeNull();
  });

  it.each([
    { ...scope, projectRef: projectRef("project:other") },
    { ...scope, credentialRevision: 2 },
    { ...scope, principalRef: principalRef("principal:other-reader") },
    { ...scope, apiOrigin: "https://other.example.test" }
  ])("does not show an accepted snapshot under a different request scope: %j", async (nextScope) => {
    const { publishUsage, user, view, source, refresh } = mountUsage();
    publishUsage();
    await user.click(screen.getByRole("button", { name: "Usage" }));
    expect(screen.getByTitle(exactQuantity)).toBeDefined();
    view.rerender(<ProjectUsage scope={nextScope} source={source} refresh={refresh} />);
    expect(screen.queryByTitle(exactQuantity)).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});


describe("ProjectUsage timed disclosure", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })));
  });

  function openUsage(withData = true) {
    const view = mountUsage();
    if (withData) view.publishUsage();
    const opener = screen.getByRole("button", { name: "Usage" });
    opener.focus();
    fireEvent.click(opener);
    return { ...view, content: screen.getByRole("region", { name: "Usage" }) };
  }

  function advance(milliseconds: number) {
    act(() => vi.advanceTimersByTime(milliseconds));
  }

  it("moves focus from the removed opener into Usage without adding a close chevron", () => {
    const { content, refresh } = openUsage();
    expect(document.activeElement).toBe(content);
    expect(screen.queryByRole("button", { name: "Usage" })).toBeNull();
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("does not move focus when opening without focus on the opener", () => {
    mountUsage().publishUsage();
    render(<button type="button">Outside usage</button>);
    const outside = screen.getByRole("button", { name: "Outside usage" });
    outside.focus();
    fireEvent.click(screen.getByRole("button", { name: "Usage" }));
    expect(screen.getByRole("region", { name: "Usage" })).toBeDefined();
    expect(document.activeElement).toBe(outside);
  });

  it.each([false, true])("closes slowly after inactivity and returns focus to its opener (data: %s)", (withData) => {
    const { content, refresh } = openUsage(withData);
    if (withData) screen.getByTitle(exactQuantity).focus();
    advance(59_999);
    expect(content.getAttribute("data-state")).toBe("open");
    advance(1);
    expect(content.getAttribute("data-state")).toBe("closing");
    advance(1099);
    expect(content.hidden).toBe(false);
    advance(1);
    expect(content.hidden).toBe(true);
    const opener = screen.getByRole("button", { name: "Usage" });
    expect(document.activeElement).toBe(opener);
    fireEvent.click(opener);
    expect(content.hidden).toBe(false);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("does not take focus back from an outside control when it finishes closing", () => {
    const { content } = openUsage();
    screen.getByTitle(exactQuantity).focus();
    advance(60_000);
    render(<button type="button">Outside usage</button>);
    const outside = screen.getByRole("button", { name: "Outside usage" });
    outside.focus();
    advance(1100);
    expect(content.hidden).toBe(true);
    expect(document.activeElement).toBe(outside);
  });

  it.each(["pointerMove", "keyDown", "click", "focus", "wheel", "touchMove"] as const)(
    "%s activity restarts the complete inactivity interval without refreshing data",
    (event) => {
      const { content, refresh } = openUsage();
      advance(59_999);
      fireEvent[event](content);
      advance(59_999);
      expect(content.getAttribute("data-state")).toBe("open");
      advance(1);
      expect(content.getAttribute("data-state")).toBe("closing");
      expect(refresh).toHaveBeenCalledOnce();
    }
  );

  it.each(["pointerMove", "keyDown", "click", "focus", "wheel", "touchMove"] as const)(
    "%s activity cancels closing and keeps Usage usable",
    (event) => {
      const { content, refresh } = openUsage();
      advance(60_000);
      expect(content.getAttribute("data-state")).toBe("closing");
      advance(550);
      fireEvent[event](content);
      expect(content.getAttribute("data-state")).toBe("open");
      advance(1100);
      expect(content.hidden).toBe(false);
      expect(content.getAttribute("data-state")).toBe("open");
      expect(refresh).toHaveBeenCalledOnce();
    }
  );

  it("finishes closing without an animation delay when reduced motion is requested", () => {
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: true })));
    const { content } = openUsage();
    advance(60_000);
    advance(0);
    expect(content.hidden).toBe(true);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Usage" }));
  });

  it.each(["open", "closing"])("retires its timers when unmounted while %s", (phase) => {
    const { view } = openUsage();
    if (phase === "closing") advance(60_000);
    view.unmount();
    advance(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});
