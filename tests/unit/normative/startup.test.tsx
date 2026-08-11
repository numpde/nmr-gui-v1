// @vitest-environment jsdom
import { within } from "@testing-library/dom";
import { afterEach, describe, expect, it, vi } from "vitest";

const bootstrapPath = "../../../src/bootstrap";
const browserCompositionPath =
  "../../../src/features/workspace/browser-workspace-ports";
const diagnosticFailure =
  "API contract job-execution-attempt-list operation and schemas must keep the reviewed shapes.";

describe("application startup", () => {
  afterEach(() => {
    document.body.replaceChildren();
    document.title = "";
    vi.doUnmock(bootstrapPath);
    vi.doUnmock(browserCompositionPath);
    vi.resetModules();
  });

  it.each([
    ["browser composition", browserCompositionPath],
    ["React bootstrap", bootstrapPath]
  ])("renders a safe unavailable page when %s cannot load", async (
    _failureEpoch,
    failingModule
  ) => {
    const moduleCalls = mockStartupModules({ failingModule });
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const rootElement = appendRoot();
    const { startApplication } = await import("../../../src/startup");

    await startApplication(rootElement);

    expectSafeStartupFailure(rootElement, consoleError);
    expect(moduleCalls.browserCompositionEvaluated).toHaveBeenCalledOnce();
    expect(moduleCalls.mountApplication).not.toHaveBeenCalled();
    if (failingModule === browserCompositionPath) {
      expect(moduleCalls.bootstrapEvaluated).not.toHaveBeenCalled();
    } else {
      expect(moduleCalls.bootstrapEvaluated).toHaveBeenCalledOnce();
    }
  });

  it("passes the exact root and browser ports to the bootstrap", async () => {
    const browserWorkspacePorts = Object.freeze({ fixture: "browser ports" });
    const mountApplication = vi.fn();
    vi.doMock(browserCompositionPath, () => ({
      BROWSER_WORKSPACE_PORTS: browserWorkspacePorts
    }));
    vi.doMock(bootstrapPath, () => ({ mountApplication }));
    const rootElement = appendRoot();
    const { startApplication } = await import("../../../src/startup");

    await startApplication(rootElement);

    expect(mountApplication).toHaveBeenCalledOnce();
    expect(mountApplication).toHaveBeenCalledWith(
      rootElement,
      browserWorkspacePorts
    );
  });

  it("renders the unavailable page when synchronous mounting fails", async () => {
    vi.doMock(browserCompositionPath, () => ({
      BROWSER_WORKSPACE_PORTS: Object.freeze({ fixture: "browser ports" })
    }));
    vi.doMock(bootstrapPath, () => ({
      mountApplication: () => {
        throw new Error(diagnosticFailure);
      }
    }));
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const rootElement = appendRoot();
    const { startApplication } = await import("../../../src/startup");

    await startApplication(rootElement);

    expectSafeStartupFailure(rootElement, consoleError);
    expect(consoleError).toHaveBeenCalledWith(
      "NMR GUI application could not start:",
      diagnosticFailure
    );
  });
});

function mockStartupModules({ failingModule }: { failingModule: string }): {
  browserCompositionEvaluated: ReturnType<typeof vi.fn>;
  bootstrapEvaluated: ReturnType<typeof vi.fn>;
  mountApplication: ReturnType<typeof vi.fn>;
} {
  const browserCompositionEvaluated = vi.fn();
  const bootstrapEvaluated = vi.fn();
  const mountApplication = vi.fn();
  vi.doMock(browserCompositionPath, () => {
    browserCompositionEvaluated();
    if (failingModule === browserCompositionPath) {
      throw new Error(diagnosticFailure);
    }
    return {
      BROWSER_WORKSPACE_PORTS: Object.freeze({ fixture: "browser ports" })
    };
  });
  vi.doMock(bootstrapPath, () => {
    bootstrapEvaluated();
    if (failingModule === bootstrapPath) throw new Error(diagnosticFailure);
    return { mountApplication };
  });
  return {
    browserCompositionEvaluated,
    bootstrapEvaluated,
    mountApplication
  };
}

function expectSafeStartupFailure(
  rootElement: HTMLElement,
  consoleError: ReturnType<typeof vi.spyOn>
): void {
  expect(within(rootElement).getByRole("heading", {
    name: "Molecular debugger unavailable"
  })).toBeTruthy();
  expect(within(rootElement).getByRole("alert").textContent).toBe(
    "The application could not start. Reload the page. If the problem continues, contact the application operator."
  );
  expect(rootElement.textContent).not.toContain(diagnosticFailure);
  expect(document.title).toBe("Molecular debugger unavailable");
  expect(consoleError).toHaveBeenCalledOnce();
  expect(consoleError).toHaveBeenCalledWith(
    "NMR GUI application could not start:",
    expect.any(String)
  );
}

function appendRoot(): HTMLElement {
  const rootElement = document.createElement("div");
  rootElement.id = "root";
  document.body.append(rootElement);
  return rootElement;
}
