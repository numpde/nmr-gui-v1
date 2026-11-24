// @vitest-environment jsdom
import { act } from "@testing-library/react";
import { within } from "@testing-library/dom";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readRuntimeConfig } from "../../../src/config/runtime-config";
import { mountColumnWorkspace } from "../../../src/column-bootstrap";
import { testWorkspacePorts } from "../helpers/workspace-ports";

beforeEach(() => localStorage.setItem("nmr-gui:welcome-shown-at", String(Date.now())));

const initialHref = window.location.href;
const initialTitle = document.title;
const browserPortsPath = "../../../src/features/workspace/browser-workspace-ports";
const mountedRoots: Array<{ container: HTMLElement; root: Root }> = [];

async function mount(): Promise<HTMLElement> {
  const container = document.createElement("div");
  document.body.append(container);

  try {
    await act(async () => {
      const root = mountColumnWorkspace(container, testWorkspacePorts(), readRuntimeConfig());
      mountedRoots.push({ container, root });
    });
  } catch (cause) { container.remove(); throw cause; }
  return container;
}

describe("current application bootstrap", () => {
  afterEach(async () => {
    localStorage.removeItem("nmr-gui:welcome-shown-at");
    delete window.__NMR_GUI_RUNTIME_CONFIG__;
    window.history.replaceState(null, "", initialHref);
    document.title = initialTitle;
    vi.doUnmock(browserPortsPath);
    vi.restoreAllMocks();
    for (const { container, root } of mountedRoots.splice(0)) {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it("mounts the application with valid runtime config", async () => {
    window.__NMR_GUI_RUNTIME_CONFIG__ = {
      nmrApiOrigin: "https://api.example.test",
      sourceCommit: null
    };

    const container = await mount();

    expect(within(container).getByRole("main", { name: "Workspace" })).toBeTruthy();
  });

  it.each([
    ["missing", undefined],
    [
      "malformed",
      { nmrApiOrigin: "https://api.example.test/v1", sourceCommit: null }
    ]
  ])("renders a safe fatal state for %s runtime config", async (_case, runtimeConfig) => {
    if (runtimeConfig === undefined) {
      localStorage.removeItem("nmr-gui:welcome-shown-at");
    delete window.__NMR_GUI_RUNTIME_CONFIG__;
    } else {
      window.__NMR_GUI_RUNTIME_CONFIG__ = runtimeConfig;
    }
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const container = document.createElement("div");
    document.body.append(container);
    window.history.replaceState(null, "", "/v1b");
    vi.doMock(browserPortsPath, () => ({ BROWSER_WORKSPACE_PORTS: testWorkspacePorts() }));
    const { startApplication } = await import("../../../src/startup");
    try {
      await startApplication(container);

      expect(
        within(container).getByRole("heading", { name: "Workspace unavailable" })
      ).toBeTruthy();
      expect(within(container).getByRole("alert").textContent).toBe(
        "The application could not complete startup, so the workspace was not opened."
      );
      expect(container.textContent).not.toContain("https://api.example.test/v1");
      expect(consoleError).toHaveBeenCalledWith(
        "Workspace application could not start:",
        runtimeConfig === undefined
          ? "Missing runtime config."
          : expect.stringContaining("nmrApiOrigin")
      );
    } finally { container.remove(); }
  });
});
