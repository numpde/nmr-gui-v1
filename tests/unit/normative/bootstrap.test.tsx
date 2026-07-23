// @vitest-environment jsdom
import { act } from "@testing-library/react";
import { within } from "@testing-library/dom";
import type { Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { mountApplication } from "../../../src/bootstrap";
import { testWorkspacePorts } from "../helpers/workspace-ports";

const mountedRoots: Array<{ container: HTMLElement; root: Root }> = [];

async function mount(): Promise<HTMLElement> {
  const container = document.createElement("div");
  document.body.append(container);

  let root: Root;
  await act(async () => {
    root = mountApplication(container, testWorkspacePorts());
  });
  mountedRoots.push({ container, root: root! });
  return container;
}

describe("application bootstrap", () => {
  afterEach(async () => {
    delete window.__NMR_GUI_RUNTIME_CONFIG__;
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

    expect(within(container).getByRole("heading", { name: "Molecular debugger" })).toBeTruthy();
  });

  it.each([
    ["missing", undefined],
    [
      "malformed",
      { nmrApiOrigin: "https://api.example.test/v1", sourceCommit: null }
    ]
  ])("renders a safe fatal state for %s runtime config", async (_case, runtimeConfig) => {
    if (runtimeConfig === undefined) {
      delete window.__NMR_GUI_RUNTIME_CONFIG__;
    } else {
      window.__NMR_GUI_RUNTIME_CONFIG__ = runtimeConfig;
    }
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const container = await mount();

    expect(
      within(container).getByRole("heading", { name: "Molecular debugger unavailable" })
    ).toBeTruthy();
    expect(within(container).getByRole("alert").textContent).toBe(
      "Runtime configuration is missing or invalid. Contact the application operator."
    );
    expect(container.textContent).not.toContain("https://api.example.test/v1");
    expect(consoleError).toHaveBeenCalledWith(
      "NMR GUI runtime configuration is missing or invalid:",
      runtimeConfig === undefined
        ? "Missing runtime config."
        : expect.stringContaining("nmrApiOrigin")
    );
  });
});
